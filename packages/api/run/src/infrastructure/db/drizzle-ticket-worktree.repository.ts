import { TicketWorktreeRepo, ticketBranchOf } from '@landed/contracts';
import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import type {
    TicketWorktreeRepository,
    WorktreeToClean,
} from '../../domain/ports/ticket-worktree.repository';
import type { TicketWorktreeRecord } from '../../domain/ticket-worktree/ticket-worktree';
import type { RunDatabase } from './database';
import { tickets, ticketWorktrees } from './schema';

type Row = typeof ticketWorktrees.$inferSelect;

const StoredRepos = z.array(TicketWorktreeRepo);

function toRecord(row: Row): TicketWorktreeRecord {
    const repos = StoredRepos.safeParse(row.repos);
    return {
        ticketId: row.ticketId,
        workspaceId: row.workspaceId,
        workerId: row.workerId,
        ticketDir: row.ticketDir,
        home: row.home,
        repos: repos.success ? repos.data : [],
        reportedAt: row.reportedAt,
        removedAt: row.removedAt,
        removalTestRunId: row.removalTestRunId,
        removalRequestedAt: row.removalRequestedAt,
    };
}

/** Stores tickets' folders in Postgres, one statement per call. */
export class DrizzleTicketWorktreeRepository implements TicketWorktreeRepository {
    constructor(private readonly db: RunDatabase) {}

    async get(ticketId: string): Promise<TicketWorktreeRecord | null> {
        const [row] = await this.db
            .select()
            .from(ticketWorktrees)
            .where(eq(ticketWorktrees.ticketId, ticketId));
        return row === undefined ? null : toRecord(row);
    }

    async save(record: TicketWorktreeRecord): Promise<void> {
        const values = {
            ticketId: record.ticketId,
            workspaceId: record.workspaceId,
            workerId: record.workerId,
            ticketDir: record.ticketDir,
            home: record.home,
            repos: [...record.repos],
            reportedAt: record.reportedAt,
            removedAt: record.removedAt,
            removalTestRunId: record.removalTestRunId,
            removalRequestedAt: record.removalRequestedAt,
        };
        await this.db
            .insert(ticketWorktrees)
            .values(values)
            .onConflictDoUpdate({
                target: ticketWorktrees.ticketId,
                set: {
                    workspaceId: values.workspaceId,
                    workerId: values.workerId,
                    ticketDir: values.ticketDir,
                    home: values.home,
                    repos: values.repos,
                    reportedAt: values.reportedAt,
                    removedAt: values.removedAt,
                    removalTestRunId: values.removalTestRunId,
                    removalRequestedAt: values.removalRequestedAt,
                },
            });
    }

    async listToClean(
        finishedBefore: Date,
        askedBefore: Date,
        limit: number,
    ): Promise<WorktreeToClean[]> {
        const rows = await this.db
            .select({
                ticketId: ticketWorktrees.ticketId,
                workspaceId: ticketWorktrees.workspaceId,
                workerId: ticketWorktrees.workerId,
                projectKey: tickets.projectKey,
                number: tickets.number,
            })
            .from(ticketWorktrees)
            .innerJoin(tickets, eq(tickets.id, ticketWorktrees.ticketId))
            .where(
                and(
                    isNull(ticketWorktrees.removedAt),
                    inArray(tickets.status, ['done', 'stopped']),
                    lt(tickets.finishedAt, finishedBefore),
                    or(
                        isNull(ticketWorktrees.removalRequestedAt),
                        lt(ticketWorktrees.removalRequestedAt, askedBefore),
                    ),
                ),
            )
            .orderBy(tickets.finishedAt)
            .limit(limit);
        return rows.map((row) => ({
            ticketId: row.ticketId,
            workspaceId: row.workspaceId,
            workerId: row.workerId,
            branch: ticketBranchOf(row.projectKey, row.number),
        }));
    }
}
