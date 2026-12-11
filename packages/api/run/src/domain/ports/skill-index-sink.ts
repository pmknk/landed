import type { GlobalScan, RepoScan } from '@landed/contracts';

/** Where the run context hands a finished skill scan: the library's index of skills. */
export interface SkillIndexSink {
    /** A repository's Repo skills, as its main branch has them now. */
    recordRepoScan(workspaceId: string, repositoryId: string, scan: RepoScan): Promise<void>;

    /** A worker machine's Global skills, as its `~/.claude/skills` has them now. */
    recordGlobalScan(workspaceId: string, workerId: string, scan: GlobalScan): Promise<void>;
}
