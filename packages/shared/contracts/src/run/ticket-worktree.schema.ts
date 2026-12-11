import { z } from 'zod';
import { WorkerId } from '../worker/worker.schema';

// Where a ticket's work lives on its worker, and what a person may do with it from the ticket
// page. The worker reports its ticket folder and each repository's worktree in a job's progress
// (`JobProgressInput.workspace`); Landed keeps the last report (`ticket_worktrees`), so the page
// shows it even while the worker is offline.
//
//   GET  /api/workspaces/:workspaceId/projects/:projectId/tickets/:number/worktree
//                                       → 200 TicketWorktreeAnswer
//   POST …/tickets/:number/worktree/remove → 201 TestRun (a `removeWorktree` job on its worker)
//   POST …/tickets/:number/worktree/open   OpenTicketFolderInput → 201 TestRun (`openFolder`)
//
// Removing takes the ticket folder and its worktrees away (`git worktree remove --force`, then
// `git worktree prune`); the ticket's branch stays, locally and on the remote. A ticket that is
// done or stopped has its folder removed by Landed `LANDED_KEEP_TICKET_DAYS` days (7 by
// default) after it finished. "Start again" makes the worktrees again from the branch.

/** The longest path a worker reports. */
export const MAX_WORKTREE_PATH_LENGTH = 2000;

const WorktreePath = z.string().min(1).max(MAX_WORKTREE_PATH_LENGTH);

/** One repository's worktree in a ticket folder. */
export const TicketWorktreeRepo = z.object({
    key: z.string().min(1).max(100),
    /** The worktree's absolute path on the worker. */
    path: WorktreePath,
    /** `landed/WEB-12`. */
    branch: z.string().min(1).max(300),
});
export type TicketWorktreeRepo = z.infer<typeof TicketWorktreeRepo>;

/** What a worker tells about a ticket's folder in a job's progress. */
export const TicketWorkspaceReport = z.object({
    /** `<landed home>/tickets/WEB-12`, absolute. */
    ticketDir: WorktreePath,
    /** The worker's home folder, so the page can show `~/.landed/…`. */
    home: z.string().max(MAX_WORKTREE_PATH_LENGTH),
    /** The worktrees the job used; earlier ones stay known. */
    repos: z.array(TicketWorktreeRepo).max(20),
});
export type TicketWorkspaceReport = z.infer<typeof TicketWorkspaceReport>;

/** A ticket's folder as Landed last heard of it. */
export const TicketWorktree = z.object({
    workerId: WorkerId,
    ticketDir: z.string(),
    home: z.string(),
    repos: z.array(TicketWorktreeRepo),
    reportedAt: z.iso.datetime(),
    /** When the folder was removed; null while it is there. */
    removedAt: z.iso.datetime().nullable(),
    /** Whether a removal is queued or running on the worker. */
    removing: z.boolean(),
});
export type TicketWorktree = z.infer<typeof TicketWorktree>;

/** `GET …/tickets/:number/worktree`: null before any job of the ticket made its folder. */
export const TicketWorktreeAnswer = z.object({ worktree: TicketWorktree.nullable() });
export type TicketWorktreeAnswer = z.infer<typeof TicketWorktreeAnswer>;

/**
 * The apps a folder opens in on a worker's machine: VS Code, Cursor, a terminal, or the file
 * manager (Finder on macOS).
 */
export const OpenFolderApp = z.enum(['vscode', 'cursor', 'terminal', 'files']);
export type OpenFolderApp = z.infer<typeof OpenFolderApp>;

/**
 * An `openFolder` job: the app and the absolute path. The worker opens only a path inside its
 * `<landed home>` or a repository folder registered for it (`allowedRoots`), never through a
 * shell.
 */
export const OpenFolderSpec = z.object({
    app: OpenFolderApp,
    path: WorktreePath,
});
export type OpenFolderSpec = z.infer<typeof OpenFolderSpec>;

/** `POST …/tickets/:number/worktree/open`: the app, and the repository (null: the ticket folder). */
export const OpenTicketFolderInput = z.object({
    app: OpenFolderApp,
    repoKey: z.string().min(1).max(100).nullable().default(null),
});
export type OpenTicketFolderInput = z.infer<typeof OpenTicketFolderInput>;

/** How many days a done or stopped ticket's folder is kept before Landed removes it. */
export const DEFAULT_KEEP_TICKET_DAYS = 7;

/**
 * The codes of the worktree endpoints besides the ticket ones: `NoTicketWorktree` (404) when
 * Landed knows no folder of the ticket (or it was removed), `TicketBusy` (409) when the ticket
 * runs or has a job that is not over.
 */
export const TicketWorktreeErrorCode = z.enum(['NoTicketWorktree', 'TicketBusy']);
export type TicketWorktreeErrorCode = z.infer<typeof TicketWorktreeErrorCode>;
