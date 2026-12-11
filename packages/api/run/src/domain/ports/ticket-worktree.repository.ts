import type { TicketWorktreeRecord } from '../ticket-worktree/ticket-worktree';

/** A ticket folder Landed's clean-up may remove: its ticket is over and was kept long enough. */
export interface WorktreeToClean {
    readonly ticketId: string;
    readonly workspaceId: string;
    readonly workerId: string;
    readonly branch: string;
}

/** Stores where tickets' work lives on their workers. */
export interface TicketWorktreeRepository {
    /** The ticket's record; null before any job reported its folder. */
    get(ticketId: string): Promise<TicketWorktreeRecord | null>;

    /** Adds or replaces the ticket's record. */
    save(record: TicketWorktreeRecord): Promise<void>;

    /**
     * Folders that are there, of tickets that are done or stopped and finished before
     * `finishedBefore`, with no removal asked for since `askedBefore`; at most `limit`.
     */
    listToClean(finishedBefore: Date, askedBefore: Date, limit: number): Promise<WorktreeToClean[]>;
}
