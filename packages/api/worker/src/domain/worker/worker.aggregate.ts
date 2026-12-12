import type { Clock } from '@landed/kernel';
import {
    MAX_WORKER_NAME_LENGTH,
    type WorkerAbilities,
    type WorkerHost,
    type WorkerStatus,
} from '@landed/contracts';
import { InvalidWorkerName } from '../worker.errors';
import type { WorkerTokens } from '../ports/worker-tokens';
import { workerStatusAt } from './worker-status';

/** Everything a worker holds, as it is stored. */
interface WorkerState {
    readonly id: string;
    readonly workspaceId: string;
    readonly name: string;
    readonly tokenHash: string;
    readonly createdAt: Date;
    readonly lastSeenAt: Date | null;
    readonly host: WorkerHost | null;
    /** The names of its secrets and whether `gh` is signed in, as it last told. */
    readonly abilities: WorkerAbilities;
    /** Who added it; null for a worker added before this was kept. */
    readonly createdBy: string | null;
    /** Whether Landed indexes the machine's own Claude Code skills (`~/.claude/skills`). */
    readonly showGlobalSkills: boolean;
}

/** The trimmed name; throws `InvalidWorkerName` unless it has 1 to 60 characters. */
function checkedName(typed: string): string {
    const name = typed.trim();
    if (name.length === 0 || name.length > MAX_WORKER_NAME_LENGTH) {
        throw new InvalidWorkerName();
    }
    return name;
}

/** A copy, each secret name once and sorted. */
function abilitiesOf(abilities: WorkerAbilities): WorkerAbilities {
    return {
        secretNames: [...new Set(abilities.secretNames)].sort(),
        githubCli: abilities.githubCli,
        terminal: abilities.terminal,
        claudeAuth: abilities.claudeAuth,
    };
}

function copyOf(host: WorkerHost): WorkerHost {
    return { hostname: host.hostname, os: host.os, version: host.version };
}

/**
 * A process a workspace's team runs on its own machine or in CI, which Landed works through.
 * It authenticates with a token that is shown once and kept only as its hash; replacing the
 * token makes the old one stop working. Its status is read from the clock: see
 * `workerStatusAt`.
 */
export class Worker {
    readonly id: string;
    readonly workspaceId: string;
    readonly name: string;
    /** Who added it; null for a worker added before this was kept. */
    readonly createdBy: string | null;
    private _tokenHash: string;
    private _showGlobalSkills: boolean;
    // Instants are kept as epoch milliseconds and handed out as fresh `Date`s.
    private readonly createdAtMs: number;
    private lastSeenAtMs: number | null;
    private _host: WorkerHost | null;
    private _abilities: WorkerAbilities;

    private constructor(state: WorkerState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this.name = state.name;
        this.createdBy = state.createdBy;
        this._showGlobalSkills = state.showGlobalSkills;
        this._tokenHash = state.tokenHash;
        this.createdAtMs = state.createdAt.getTime();
        this.lastSeenAtMs = state.lastSeenAt?.getTime() ?? null;
        this._host = state.host === null ? null : copyOf(state.host);
        this._abilities = abilitiesOf(state.abilities);
    }

    /**
     * A new worker of the workspace, not seen yet; its token is returned here once and never
     * kept. Throws `InvalidWorkerName` unless the trimmed name has 1 to 60 characters.
     */
    static register(props: {
        id: string;
        workspaceId: string;
        name: string;
        /** The person who adds it. */
        createdBy: string;
        tokens: WorkerTokens;
        clock: Clock;
    }): { worker: Worker; token: string } {
        const name = checkedName(props.name);
        const token = props.tokens.issue();
        const worker = new Worker({
            id: props.id,
            workspaceId: props.workspaceId,
            name,
            tokenHash: props.tokens.hash(token),
            createdAt: props.clock.now(),
            lastSeenAt: null,
            host: null,
            abilities: {
                secretNames: [],
                githubCli: false,
                terminal: false,
                claudeAuth: 'unknown',
            },
            createdBy: props.createdBy,
            showGlobalSkills: false,
        });
        return { worker, token };
    }

    /** A worker as it was stored; for repositories only, so no rule is checked. */
    static restore(state: WorkerState): Worker {
        return new Worker(state);
    }

    get tokenHash(): string {
        return this._tokenHash;
    }

    get createdAt(): Date {
        return new Date(this.createdAtMs);
    }

    /** When its last hello or heartbeat arrived; null until its first hello. */
    get lastSeenAt(): Date | null {
        return this.lastSeenAtMs === null ? null : new Date(this.lastSeenAtMs);
    }

    /** The machine its last hello told about; null until its first hello. */
    get host(): WorkerHost | null {
        return this._host === null ? null : copyOf(this._host);
    }

    /** The names of its secrets (never a value) and whether `gh` is signed in. */
    get abilities(): WorkerAbilities {
        return abilitiesOf(this._abilities);
    }

    /**
     * Whether a person may open terminals on it: the person who added it, or the workspace's
     * Owner or an Admin (`isOwnerOrAdmin`).
     */
    mayOpenTerminal(userId: string, isOwnerOrAdmin: boolean): boolean {
        return isOwnerOrAdmin || (this.createdBy !== null && this.createdBy === userId);
    }

    /** Whether Landed indexes the machine's own Claude Code skills; off until turned on. */
    get showGlobalSkills(): boolean {
        return this._showGlobalSkills;
    }

    /** Turns the index of the machine's own Claude Code skills on or off. */
    setShowGlobalSkills(show: boolean): void {
        this._showGlobalSkills = show;
    }

    statusAt(now: Date): WorkerStatus {
        return workerStatusAt(this.lastSeenAt, now);
    }

    /**
     * A new token in place of the current one, returned here once; the old one stops working.
     * The process that held it is cut off, so the worker waits for a hello with the new one.
     */
    replaceToken(tokens: WorkerTokens): string {
        const token = tokens.issue();
        this._tokenHash = tokens.hash(token);
        this.lastSeenAtMs = null;
        return token;
    }

    /**
     * The worker (re)connected from this host: it is seen now, and its host and what it told
     * of its abilities are kept.
     */
    hello(host: WorkerHost, abilities: Partial<WorkerAbilities>, clock: Clock): void {
        this._host = copyOf(host);
        this.tell(abilities);
        this.lastSeenAtMs = clock.now().getTime();
    }

    /** The worker is still connected: it is seen now, with what it told of its abilities. */
    heartbeat(abilities: Partial<WorkerAbilities>, clock: Clock): void {
        this.tell(abilities);
        this.lastSeenAtMs = clock.now().getTime();
    }

    private tell(abilities: Partial<WorkerAbilities>): void {
        this._abilities = abilitiesOf({
            secretNames: abilities.secretNames ?? this._abilities.secretNames,
            githubCli: abilities.githubCli ?? this._abilities.githubCli,
            terminal: abilities.terminal ?? this._abilities.terminal,
            claudeAuth: abilities.claudeAuth ?? this._abilities.claudeAuth,
        });
    }
}
