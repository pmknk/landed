import type { SessionRepository } from './session.repository';
import type { UserRepository } from './user.repository';

/** The stores a transaction's work writes through; writes elsewhere are not part of it. */
export interface IdentityTransactionScope {
    readonly users: UserRepository;
    readonly sessions: SessionRepository;
}

/**
 * Stores a new user and its first session, or a new session and the one it replaces,
 * together or not at all.
 */
export interface IdentityTransaction {
    /**
     * Runs `work` in one transaction: resolves with what it resolved with once its writes are
     * kept, or rejects with its error and keeps none of them.
     */
    run<T>(work: (scope: IdentityTransactionScope) => Promise<T>): Promise<T>;
}
