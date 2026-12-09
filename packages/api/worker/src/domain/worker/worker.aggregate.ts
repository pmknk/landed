import type { Clock } from '@landed/kernel';
import { MAX_WORKER_NAME_LENGTH, type WorkerHost, type WorkerStatus } from '@landed/contracts';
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
}

/** The trimmed name; throws `InvalidWorkerName` unless it has 1 to 60 characters. */
function checkedName(typed: string): string {
    const name = typed.trim();
    if (name.length === 0 || name.length > MAX_WORKER_NAME_LENGTH) {
        throw new InvalidWorkerName();
    }
    return name;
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
    private _tokenHash: string;
    // Instants are kept as epoch milliseconds and handed out as fresh `Date`s.
    private readonly createdAtMs: number;
    private lastSeenAtMs: number | null;
    private _host: WorkerHost | null;

    private constructor(state: WorkerState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this.name = state.name;
        this._tokenHash = state.tokenHash;
        this.createdAtMs = state.createdAt.getTime();
        this.lastSeenAtMs = state.lastSeenAt?.getTime() ?? null;
        this._host = state.host === null ? null : copyOf(state.host);
    }

    /**
     * A new worker of the workspace, not seen yet; its token is returned here once and never
     * kept. Throws `InvalidWorkerName` unless the trimmed name has 1 to 60 characters.
     */
    static register(props: {
        id: string;
        workspaceId: string;
        name: string;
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

    /** The worker (re)connected from this host: it is seen now and its host is kept. */
    hello(host: WorkerHost, clock: Clock): void {
        this._host = copyOf(host);
        this.lastSeenAtMs = clock.now().getTime();
    }

    /** The worker is still connected: it is seen now. */
    heartbeat(clock: Clock): void {
        this.lastSeenAtMs = clock.now().getTime();
    }
}
