import { sql } from 'drizzle-orm';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { Library } from '../../domain/ports/library';
import type { RunDatabase } from './database';
import { DrizzleChatRepository } from './drizzle-chat.repository';
import { DrizzleConductorRepository } from './drizzle-conductor.repository';
import { DrizzleInboxRepository } from './drizzle-inbox.repository';
import { DrizzleJobRepository } from './drizzle-job.repository';
import { DrizzleTestRunRepository } from './drizzle-test-run.repository';
import { DrizzleTicketRepository } from './drizzle-ticket.repository';
import { DrizzleTicketWorktreeRepository } from './drizzle-ticket-worktree.repository';
import { DrizzleUsageRepository } from './drizzle-usage.repository';

/**
 * One Postgres transaction per run, holding a transaction-scoped advisory lock on its key, so
 * runs under the same key wait for each other until commit or rollback.
 */
export class DrizzleRunTransaction implements RunTransaction {
    constructor(
        private readonly db: RunDatabase,
        private readonly library?: Library,
        /** Told of each workspace with a job written as queued, after the commit. */
        private readonly onQueued?: (workspaceId: string) => void,
    ) {}

    async runLocked<T>(key: string, work: (scope: RunScope) => Promise<T>): Promise<T> {
        const queued = new Set<string>();
        const result = await this.db.transaction(async (tx) => {
            await tx.execute(
                sql`SELECT pg_advisory_xact_lock(hashtextextended(${`run:${key}`}, 0))`,
            );
            return work({
                tickets: new DrizzleTicketRepository(tx),
                jobs: new DrizzleJobRepository(tx, (workspaceId) => queued.add(workspaceId)),
                inbox: new DrizzleInboxRepository(tx),
                testRuns: new DrizzleTestRunRepository(tx),
                chats: new DrizzleChatRepository(tx),
                usage: new DrizzleUsageRepository(tx),
                worktrees: new DrizzleTicketWorktreeRepository(tx),
                conductor: new DrizzleConductorRepository(tx),
                ...(this.library === undefined ? {} : { library: this.library }),
            });
        });
        for (const workspaceId of queued) this.onQueued?.(workspaceId);
        return result;
    }
}
