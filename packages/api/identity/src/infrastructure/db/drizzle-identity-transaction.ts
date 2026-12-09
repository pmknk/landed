import type { Clock } from '@landed/kernel';
import type {
    IdentityTransaction,
    IdentityTransactionScope,
} from '../../domain/ports/identity-transaction';
import type { IdentityDatabase } from './database';
import { DrizzleSessionRepository } from './drizzle-session.repository';
import { DrizzleUserRepository } from './drizzle-user.repository';

/**
 * One Postgres transaction for a user and session change: committed when the work resolves,
 * rolled back when it rejects. Sessions loaded in it read their status from the clock it is
 * given.
 */
export class DrizzleIdentityTransaction implements IdentityTransaction {
    constructor(
        private readonly db: IdentityDatabase,
        private readonly clock: Clock,
    ) {}

    run<T>(work: (scope: IdentityTransactionScope) => Promise<T>): Promise<T> {
        return this.db.transaction((tx) =>
            work({
                users: new DrizzleUserRepository(tx),
                sessions: new DrizzleSessionRepository(tx, this.clock),
            }),
        );
    }
}
