import { sql } from 'drizzle-orm';
import type {
    WorkspaceTransaction,
    WorkspaceTransactionScope,
} from '../../domain/ports/workspace-transaction';
import type { WorkspaceDatabase } from './database';
import { DrizzleMembershipReadModel } from './drizzle-membership-read-model';
import { DrizzleWorkspaceRepository } from './drizzle-workspace.repository';

/**
 * One Postgres transaction per run, holding a transaction-scoped advisory lock on the user id,
 * so runs for the same user wait for each other until commit or rollback. No table or index
 * is added: later features let a user join more workspaces, so membership is not unique per
 * user.
 */
export class DrizzleWorkspaceTransaction implements WorkspaceTransaction {
    constructor(private readonly db: WorkspaceDatabase) {}

    runForUser<T>(
        userId: string,
        work: (scope: WorkspaceTransactionScope) => Promise<T>,
    ): Promise<T> {
        return this.db.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
            return work({
                workspaces: new DrizzleWorkspaceRepository(tx),
                memberships: new DrizzleMembershipReadModel(tx),
            });
        });
    }
}
