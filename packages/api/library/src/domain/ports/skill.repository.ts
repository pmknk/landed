import type { Skill } from '../skill/skill.aggregate';

/** Stores a workspace's skills. A folder name is unique in its workspace. */
export interface SkillRepository {
    /** Stores a new skill; throws `SkillFolderTaken` when another has its folder name. */
    add(skill: Skill): Promise<void>;

    /**
     * Writes the skill's settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not, `SkillFolderTaken` when another has its folder name.
     */
    save(skill: Skill, expectedVersion: number): Promise<void>;

    /** Removes the skill. Removing a removed skill does nothing. */
    delete(skill: Skill): Promise<void>;

    /** The workspace's skill with this id; null when the workspace has none. */
    get(workspaceId: string, skillId: string): Promise<Skill | null>;

    /** The workspace's skills, by name (then by id). */
    listByWorkspace(workspaceId: string): Promise<Skill[]>;
}
