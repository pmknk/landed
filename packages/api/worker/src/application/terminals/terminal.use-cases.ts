import type { Clock, IdGenerator } from '@landed/kernel';
import type { OpenTerminalInput, TerminalSession, WorkerTerminals } from '@landed/contracts';
import {
    NotAllowedToUseTerminal,
    TerminalOff,
    TerminalOpenFailed,
    TerminalSessionNotFound,
    TerminalUnavailable,
} from '../../domain/worker.errors';
import type { RepositoryFolders } from '../../domain/ports/repository-folders';
import { TerminalRefused, type TerminalRelay } from '../../domain/ports/terminal-relay';
import type { TerminalSessions } from '../../domain/ports/terminal-sessions';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import type { TerminalSessionRecord } from '../../domain/terminal/terminal-session';
import type { Worker } from '../../domain/worker/worker.aggregate';
import { workerOfMember } from '../workers/member-access';

// Terminals on a worker. Who may: the person who added the worker, the workspace's Owner or an
// Admin (`Worker.mayOpenTerminal`); anyone else of the workspace is refused with
// `NotAllowedToUseTerminal`, anyone outside it with `WorkerNotFound`. A session is only ever
// attached to by the person who opened it. Only metadata is kept; the bytes go through the
// relay and nowhere else.

interface TerminalDeps {
    readonly workers: WorkerRepository;
    readonly workspaces: Workspaces;
    readonly sessions: TerminalSessions;
    readonly relay: TerminalRelay;
    readonly clock: Clock;
}

interface WorkerRef {
    readonly userId: string;
    readonly workspaceId: string;
    readonly workerId: string;
}

/** The worker and whether the user may open terminals on it. */
async function terminalAccess(
    deps: TerminalDeps,
    input: WorkerRef,
): Promise<{ worker: Worker; allowed: boolean }> {
    const worker = await workerOfMember(deps, input);
    const ownerOrAdmin = await deps.workspaces.isOwnerOrAdmin(input.userId, input.workspaceId);
    return { worker, allowed: worker.mayOpenTerminal(input.userId, ownerOrAdmin) };
}

/** The worker, when the user may use its terminal and it is on; throws otherwise. */
async function usableWorker(deps: TerminalDeps, input: WorkerRef): Promise<Worker> {
    const { worker, allowed } = await terminalAccess(deps, input);
    if (!allowed) throw new NotAllowedToUseTerminal();
    if (!worker.abilities.terminal) throw new TerminalOff();
    return worker;
}

export function terminalViewOf(record: TerminalSessionRecord): TerminalSession {
    return {
        id: record.id,
        workerId: record.workerId,
        start: record.start,
        label: record.label,
        folder: record.folder,
        branch: record.branch,
        ticketKey: record.ticketKey,
        startedAt: record.startedAt.toISOString(),
        endedAt: record.endedAt?.toISOString() ?? null,
    };
}

/** Whether the worker's terminal is on, whether the user may use it, and their open sessions. */
export class GetWorkerTerminals {
    constructor(private readonly deps: TerminalDeps) {}

    async execute(input: WorkerRef): Promise<WorkerTerminals> {
        const { worker, allowed } = await terminalAccess(this.deps, input);
        const sessions = allowed ? await this.deps.sessions.listOpen(worker.id, input.userId) : [];
        return {
            enabled: worker.abilities.terminal,
            allowed,
            connected: this.deps.relay.isConnected(worker.id),
            sessions: sessions.map(terminalViewOf),
        };
    }
}

/**
 * Opens a terminal on the worker: refused unless the user may, the worker's terminal is on and
 * its channel is connected. A repository folder must be one registered for this worker; the
 * worker checks every folder again against its own allowed roots.
 */
export class OpenTerminal {
    constructor(
        private readonly deps: TerminalDeps & {
            readonly folders: RepositoryFolders;
            readonly ids: IdGenerator;
        },
    ) {}

    async execute(input: WorkerRef & { open: OpenTerminalInput }): Promise<TerminalSession> {
        const worker = await usableWorker(this.deps, input);
        if (!this.deps.relay.isConnected(worker.id)) throw new TerminalUnavailable();
        const { open } = input;
        const repositoryFolders = await this.deps.folders.foldersOn(worker.workspaceId, worker.id);
        if (open.target.kind === 'repository' && !repositoryFolders.includes(open.target.folder)) {
            throw new TerminalOpenFailed('That folder is not a repository folder on this worker.');
        }
        const sessionId = this.deps.ids.next();
        let opened;
        try {
            opened = await this.deps.relay.open(worker.id, {
                sessionId,
                target: open.target,
                start: open.start,
                resumeSessionId: open.start === 'resume' ? open.resumeSessionId : null,
                repositoryFolders,
                cols: open.cols,
                rows: open.rows,
            });
        } catch (error) {
            if (error instanceof TerminalRefused) throw new TerminalOpenFailed(error.message);
            throw new TerminalUnavailable();
        }
        const record: TerminalSessionRecord = {
            id: sessionId,
            workspaceId: worker.workspaceId,
            workerId: worker.id,
            userId: input.userId,
            start: open.start,
            label: opened.label,
            folder: opened.folder,
            branch: opened.branch,
            ticketKey: open.target.kind === 'ticket' ? open.target.ticketKey : null,
            startedAt: this.deps.clock.now(),
            endedAt: null,
        };
        await this.deps.sessions.add(record);
        return terminalViewOf(record);
    }
}

/** The user's open session on the worker; throws `TerminalSessionNotFound` otherwise. */
async function ownSession(
    deps: TerminalDeps,
    worker: Worker,
    userId: string,
    sessionId: string,
): Promise<TerminalSessionRecord> {
    const record = await deps.sessions.get(sessionId);
    if (
        record === null ||
        record.workerId !== worker.id ||
        record.userId !== userId ||
        record.endedAt !== null
    ) {
        throw new TerminalSessionNotFound();
    }
    return record;
}

/** Ends the user's session: the worker kills its pty; the session is kept as ended. */
export class EndTerminal {
    constructor(private readonly deps: TerminalDeps) {}

    async execute(input: WorkerRef & { sessionId: string }): Promise<void> {
        const { worker, allowed } = await terminalAccess(this.deps, input);
        if (!allowed) throw new NotAllowedToUseTerminal();
        const record = await ownSession(this.deps, worker, input.userId, input.sessionId);
        this.deps.relay.end(worker.id, record.id);
        await this.deps.sessions.end(record.id, this.deps.clock.now());
    }
}

/**
 * Checks a browser's terminal stream before its socket is accepted: the user may use the
 * worker's terminal (checked afresh), it is on, and the session is theirs and still open.
 */
export class AuthorizeTerminalStream {
    constructor(private readonly deps: TerminalDeps) {}

    async execute(input: WorkerRef & { sessionId: string }): Promise<TerminalSessionRecord> {
        const worker = await usableWorker(this.deps, input);
        return ownSession(this.deps, worker, input.userId, input.sessionId);
    }
}

/** What the worker's terminal channel reports: a session ended, or the ones still running. */
export class RecordTerminalSessions {
    constructor(private readonly deps: Pick<TerminalDeps, 'sessions' | 'clock'>) {}

    /** The worker's pty of this session is gone. */
    async ended(workerId: string, sessionId: string): Promise<void> {
        const record = await this.deps.sessions.get(sessionId);
        if (record === null || record.workerId !== workerId) return;
        await this.deps.sessions.end(sessionId, this.deps.clock.now());
    }

    /** The worker (re)connected with these sessions running; any other open one is over. */
    async running(workerId: string, sessionIds: readonly string[]): Promise<void> {
        await this.deps.sessions.endAllExcept(workerId, sessionIds, this.deps.clock.now());
    }
}
