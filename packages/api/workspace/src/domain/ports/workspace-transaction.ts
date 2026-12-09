import type { MembershipReadModel } from './membership.read-model';
import type { WorkspaceRepository } from './workspace.repository';

/** The stores a run's work reads and writes through; anything else is not part of the run. */
export interface WorkspaceTransactionScope {
    readonly workspaces: WorkspaceRepository;
    readonly memberships: MembershipReadModel;
}

/**
 * Runs work about one user's workspaces as one transaction, one run per user at a time, so a
 * check of the user's memberships and the save that depends on it cannot interleave with
 * another run for the same user (two requests at once create one workspace).
 */
export interface WorkspaceTransaction {
    /**
     * Waits for any other run for `userId`, then runs `work` in one transaction: resolves
     * with what it resolved with once its writes are kept, or rejects with its error and
     * keeps none of them.
     */
    runForUser<T>(
        userId: string,
        work: (scope: WorkspaceTransactionScope) => Promise<T>,
    ): Promise<T>;
}
