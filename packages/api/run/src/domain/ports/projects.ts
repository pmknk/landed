import type { ProjectRepository } from '@landed/contracts';

/** What the run context reads of a project, which belongs to the project context. */
export interface RunProject {
    readonly id: string;
    readonly name: string;
    readonly key: string;
    readonly workerId: string | null;
    /** Its repositories on the worker; one is primary. */
    readonly repositories: readonly ProjectRepository[];
    /** The kinds of ticket it has, by name. */
    readonly ticketTypes: readonly string[];
}

/** The projects, as the project context answers for them. */
export interface Projects {
    /**
     * The workspace's project, as its member `userId` sees it; throws the project context's
     * `ProjectNotFound` otherwise.
     */
    get(userId: string, workspaceId: string, projectId: string): Promise<RunProject>;
}
