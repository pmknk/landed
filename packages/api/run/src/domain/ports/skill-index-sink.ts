import type {
    BranchPrStatus,
    GlobalScan,
    ItemChange,
    RepoScan,
    RepoWriteResult,
} from '@landed/contracts';

/**
 * Where the run context hands finished library jobs: the library's index of what lives in
 * repositories and on machines, and its record of the changes made through branches.
 */
export interface SkillIndexSink {
    /** A repository's Repo skills, as its main branch has them now. */
    recordRepoScan(workspaceId: string, repositoryId: string, scan: RepoScan): Promise<void>;

    /** A worker machine's Global skills, as its `~/.claude/skills` has them now. */
    recordGlobalScan(workspaceId: string, workerId: string, scan: GlobalScan): Promise<void>;

    /** A `writeRepo` finished: the item's change on its branch, by the worker that wrote it. */
    recordRepoWrite(
        workspaceId: string,
        repositoryId: string,
        workerId: string,
        result: RepoWriteResult,
        title: string,
    ): Promise<void>;

    /**
     * A `prStatus` finished: the pull requests' states. Answers whether one of the repository's
     * changes became merged (its main branch is read again then).
     */
    recordPrStatus(
        workspaceId: string,
        repositoryId: string,
        prs: readonly BranchPrStatus[],
    ): Promise<{ merged: boolean }>;

    /** The repository's changes still waiting in their branches (open or pushed). */
    pendingChanges(workspaceId: string, repositoryId: string): Promise<ItemChange[]>;
}
