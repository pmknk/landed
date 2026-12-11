import { z } from 'zod';
import { TicketStatus } from './ticket.schema';

/** One ticket pinned to a worker that is still going (running, waiting or stuck). */
export const WorkerTicketRun = z.object({
    ticketId: z.uuid(),
    projectId: z.uuid(),
    /** `WEB-142`: also the name of its folder in `<landed home>/tickets` on the worker. */
    key: z.string(),
    title: z.string(),
    status: TicketStatus,
    /** The title of the block it is at; null before it starts. */
    currentNodeTitle: z.string().nullable(),
    /** Its primary repository's key; null when it works without one. */
    repositoryKey: z.string().nullable(),
    /** `landed/WEB-142`. */
    branch: z.string(),
    /** The latest Claude Code session of its agent steps, to `claude --resume`; null if none. */
    sessionId: z.string().nullable(),
    updatedAt: z.iso.datetime(),
});
export type WorkerTicketRun = z.infer<typeof WorkerTicketRun>;

/** A recent Claude Code session of a ticket's agent step on the worker, to continue it. */
export const WorkerRecentSession = z.object({
    sessionId: z.string(),
    ticketKey: z.string(),
    ticketTitle: z.string(),
    /** The step's title. */
    stepTitle: z.string(),
    repositoryKey: z.string().nullable(),
    at: z.iso.datetime(),
});
export type WorkerRecentSession = z.infer<typeof WorkerRecentSession>;

/**
 * `GET /api/workspaces/:workspaceId/workers/:workerId/ticket-runs`, for any member: the tickets
 * pinned to the worker that are going, newest first, the ones it worked on lately (for the
 * terminal's folder list) and the latest Claude sessions of their agent steps.
 */
export const WorkerTicketRuns = z.object({
    running: z.array(WorkerTicketRun),
    recent: z.array(WorkerTicketRun),
    recentSessions: z.array(WorkerRecentSession),
});
export type WorkerTicketRuns = z.infer<typeof WorkerTicketRuns>;
