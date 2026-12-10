/** What the pipeline context reads about projects, which belong to the project context. */
export interface Projects {
    /**
     * Resolves when the workspace has the project and the user is its member; otherwise throws
     * the project context's `ProjectNotFound`, so a pipeline answers as its project does.
     */
    assertVisible(userId: string, workspaceId: string, projectId: string): Promise<void>;

    /** The ids of the workspace's projects, as its member `userId` sees them. */
    idsOf(userId: string, workspaceId: string): Promise<ReadonlySet<string>>;
}
