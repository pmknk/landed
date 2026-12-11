import type { GlobalSkill, RepoSkill, SkillIndex } from '@landed/contracts';

/**
 * The index of a workspace's Repo and Global skills: metadata from their last scan, never
 * their files' content.
 */
export interface SkillIndexRepository {
    /** The repository's Repo skills are now these, and only these. */
    replaceRepo(
        workspaceId: string,
        repositoryId: string,
        skills: readonly RepoSkill[],
    ): Promise<void>;

    /** The worker machine's Global skills are now these, and only these. */
    replaceGlobal(
        workspaceId: string,
        workerId: string,
        skills: readonly GlobalSkill[],
    ): Promise<void>;

    /** Every Repo and Global skill of the workspace, by folder. */
    list(workspaceId: string): Promise<SkillIndex>;
}
