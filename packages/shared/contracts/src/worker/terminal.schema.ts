import { z } from 'zod';
import { RepositoryFolder, RepositoryKey } from '../project/repository.schema';
import { WorkerId } from './worker.schema';

// Terminal contracts: a terminal (a pty) on a worker's machine, shown in the web app. The worker
// runs the pty and keeps a bounded scrollback; the API only relays bytes between the browser's
// WebSocket and the worker's outbound one, and keeps each session's metadata (who, worker,
// folder, kind, started/ended), never its bytes. Off unless the worker is started with
// `--allow-terminal`; only the person who added the worker, an Owner or an Admin may open one.

/** How long a terminal keeps running on the worker once nobody watches it. */
export const TERMINAL_KEEP_ALIVE_MINUTES = 30;

/** How much of a terminal's latest output the worker keeps, replayed when someone reattaches. */
export const TERMINAL_SCROLLBACK_BYTES = 200 * 1024;

/** The longest one input frame from the browser, in bytes (a paste). */
export const MAX_TERMINAL_INPUT_BYTES = 64 * 1024;

/** How a terminal starts: `claude`, the user's login shell, or `claude --resume <session>`. */
export const TerminalStart = z.enum(['claude', 'shell', 'resume']);
export type TerminalStart = z.infer<typeof TerminalStart>;

export const TerminalSessionId = z.uuid();
export type TerminalSessionId = z.infer<typeof TerminalSessionId>;

/** A ticket's folder name on the worker, `WEB-142`: never a path. */
export const TicketFolderKey = z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);

/** The terminal's size in character cells. */
export const TerminalSize = z.object({
    cols: z.number().int().min(10).max(500),
    rows: z.number().int().min(4).max(300),
});
export type TerminalSize = z.infer<typeof TerminalSize>;

/**
 * Where a terminal opens. The worker turns it into a folder and refuses one outside its
 * repositories' folders, `<landed home>` and the home folder:
 * - `repository`: a repository's folder registered for this worker (checked by the API too);
 * - `ticket`: a ticket's worktree, `<landed home>/tickets/<ticketKey>/<repositoryKey>`, or the
 *   ticket's folder when it has no such worktree;
 * - `home`: the home folder.
 */
export const TerminalTarget = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('repository'), folder: RepositoryFolder }),
    z.object({
        kind: z.literal('ticket'),
        ticketKey: TicketFolderKey,
        repositoryKey: RepositoryKey.nullable(),
    }),
    z.object({ kind: z.literal('home') }),
]);
export type TerminalTarget = z.infer<typeof TerminalTarget>;

/** `POST /api/workspaces/:workspaceId/workers/:workerId/terminals`. */
export const OpenTerminalInput = z
    .object({
        target: TerminalTarget,
        start: TerminalStart,
        /** For `resume`: Claude Code's session id; plain `claude` when the worker lacks it. */
        resumeSessionId: z.uuid().nullable().default(null),
    })
    .extend(TerminalSize.shape);
export type OpenTerminalInput = z.infer<typeof OpenTerminalInput>;

/** One terminal session, as the web app lists it: metadata only. */
export const TerminalSession = z.object({
    id: TerminalSessionId,
    workerId: WorkerId,
    start: TerminalStart,
    /** What runs, as the worker started it: `claude`, `zsh`, `claude --resume`. */
    label: z.string(),
    /** The folder, `~` for the home folder. */
    folder: z.string(),
    /** The folder's git branch when it is in a git repository; null otherwise. */
    branch: z.string().nullable(),
    /** The ticket it was opened on; null otherwise. */
    ticketKey: z.string().nullable(),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime().nullable(),
});
export type TerminalSession = z.infer<typeof TerminalSession>;

/** `GET /api/workspaces/:workspaceId/workers/:workerId/terminals`. */
export const WorkerTerminals = z.object({
    /** Whether the worker was started with `--allow-terminal`, as it last told. */
    enabled: z.boolean(),
    /** Whether this person may open terminals on it (its creator, an Owner or an Admin). */
    allowed: z.boolean(),
    /** Whether the worker's terminal channel is connected to the API now. */
    connected: z.boolean(),
    /** This person's sessions on the worker that have not ended, newest first. */
    sessions: z.array(TerminalSession),
});
export type WorkerTerminals = z.infer<typeof WorkerTerminals>;

// The browser's WebSocket: `/api/workspaces/:workspaceId/workers/:workerId/terminals/:id/stream`.
// Binary frames carry bytes (keys typed in, output shown); text frames carry JSON control.

/** Browser → API control messages. */
export const TerminalClientMessage = z.discriminatedUnion('type', [
    z.object({ type: z.literal('resize') }).extend(TerminalSize.shape),
]);
export type TerminalClientMessage = z.infer<typeof TerminalClientMessage>;

/**
 * What the browser's socket is told: `attached` (the scrollback follows, so the screen is
 * cleared first), `exited` (the program ended), `ended` (the session is over or unknown),
 * `workerGone` (the worker's channel dropped; the session may come back), `replaced` (the
 * session was opened in another window).
 */
export const TerminalStreamState = z.enum([
    'attached',
    'exited',
    'ended',
    'workerGone',
    'replaced',
]);
export type TerminalStreamState = z.infer<typeof TerminalStreamState>;

/** API → browser control messages. */
export const TerminalServerMessage = z.object({
    type: z.literal('status'),
    state: TerminalStreamState,
    exitCode: z.number().int().nullable().default(null),
});
export type TerminalServerMessage = z.infer<typeof TerminalServerMessage>;

/** Close codes of the browser's socket that it must not reconnect after. */
export const TerminalCloseCode = {
    /** The session ended or is unknown. */
    Ended: 4404,
    /** Not allowed (not signed in, not the session's person, another origin). */
    Refused: 4403,
    /** The session was opened in another window. */
    Replaced: 4409,
} as const;

// The worker's WebSocket: `/api/worker-api/terminal`, with its token as a bearer token. One per
// worker; it multiplexes every session. Binary frames are a session id (36 ASCII bytes) and then
// the bytes; text frames are JSON control.

/** The length of the session id that starts every binary frame on the worker's socket. */
export const TERMINAL_FRAME_ID_BYTES = 36;

/** API → worker control messages. */
export const TerminalToWorker = z.discriminatedUnion('type', [
    z
        .object({
            type: z.literal('open'),
            sessionId: TerminalSessionId,
            target: TerminalTarget,
            start: TerminalStart,
            resumeSessionId: z.uuid().nullable(),
            /** The worker's registered repository folders: allowed roots besides home. */
            repositoryFolders: z.array(RepositoryFolder).max(500),
        })
        .extend(TerminalSize.shape),
    z.object({ type: z.literal('attach'), sessionId: TerminalSessionId }),
    z.object({ type: z.literal('detach'), sessionId: TerminalSessionId }),
    z
        .object({ type: z.literal('resize'), sessionId: TerminalSessionId })
        .extend(TerminalSize.shape),
    z.object({ type: z.literal('end'), sessionId: TerminalSessionId }),
]);
export type TerminalToWorker = z.infer<typeof TerminalToWorker>;

/** Worker → API control messages. */
export const TerminalFromWorker = z.discriminatedUnion('type', [
    /** Sent first: the sessions still running on the worker. */
    z.object({ type: z.literal('hello'), sessions: z.array(TerminalSessionId).max(1000) }),
    z.object({
        type: z.literal('opened'),
        sessionId: TerminalSessionId,
        label: z.string().max(200),
        folder: z.string().max(4096),
        branch: z.string().max(255).nullable(),
    }),
    z.object({
        type: z.literal('openFailed'),
        sessionId: TerminalSessionId,
        /** One line in plain words, never holding a secret. */
        reason: z.string().max(500),
    }),
    z.object({
        type: z.literal('exited'),
        sessionId: TerminalSessionId,
        exitCode: z.number().int().nullable(),
        /** `exit` (the program ended), `idle` (nobody watched for 30 min), `ended` (asked). */
        why: z.enum(['exit', 'idle', 'ended']),
    }),
]);
export type TerminalFromWorker = z.infer<typeof TerminalFromWorker>;
