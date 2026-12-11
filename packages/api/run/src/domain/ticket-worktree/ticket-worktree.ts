import type { TicketWorkspaceReport, TicketWorktreeRepo } from '@landed/contracts';

/** Where a ticket's work lives on its worker, as the worker last reported it. */
export interface TicketWorktreeRecord {
    readonly ticketId: string;
    readonly workspaceId: string;
    readonly workerId: string;
    readonly ticketDir: string;
    readonly home: string;
    readonly repos: readonly TicketWorktreeRepo[];
    readonly reportedAt: Date;
    /** When a `removeWorktree` job removed the folder; null while it is there. */
    readonly removedAt: Date | null;
    /** The last removal asked for (a test run) and when; null before any. */
    readonly removalTestRunId: string | null;
    readonly removalRequestedAt: Date | null;
}

/**
 * The record after a worker's report: the folder is there again, the repositories it reported
 * replace those of the same key and the others stay known — unless the folder had been removed
 * or the ticket moved to another worker, when only the report counts.
 */
export function reportedWorktree(
    previous: TicketWorktreeRecord | null,
    at: { ticketId: string; workspaceId: string; workerId: string; now: Date },
    report: TicketWorkspaceReport,
): TicketWorktreeRecord {
    const keep =
        previous !== null &&
        previous.removedAt === null &&
        previous.workerId === at.workerId &&
        previous.ticketDir === report.ticketDir;
    const reported = new Map(report.repos.map((repo) => [repo.key, repo]));
    const earlier = keep ? previous.repos.filter(({ key }) => !reported.has(key)) : [];
    return {
        ticketId: at.ticketId,
        workspaceId: at.workspaceId,
        workerId: at.workerId,
        ticketDir: report.ticketDir,
        home: report.home,
        repos: [...earlier, ...report.repos],
        reportedAt: at.now,
        removedAt: null,
        removalTestRunId: keep ? previous.removalTestRunId : null,
        removalRequestedAt: keep ? previous.removalRequestedAt : null,
    };
}
