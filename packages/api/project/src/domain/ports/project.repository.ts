import type { Project } from '../project/project.aggregate';

/** Stores a workspace's projects. A key is unique in its workspace. */
export interface ProjectRepository {
    /** Stores a new project; throws `ProjectKeyTaken` when another has its key. */
    add(project: Project): Promise<void>;

    /**
     * Writes the project's settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not, `ProjectKeyTaken` when another has its key.
     */
    save(project: Project, expectedVersion: number): Promise<void>;

    /** Removes the project. Removing a removed project does nothing. */
    delete(project: Project): Promise<void>;

    /** The workspace's project with this id; null when the workspace has none. */
    get(workspaceId: string, projectId: string): Promise<Project | null>;

    /** The workspace's projects, by name (then by id). */
    listByWorkspace(workspaceId: string): Promise<Project[]>;
}
