/** What the project context reads about workers, which belong to the worker context. */
export interface Workers {
    /**
     * The ids of the workspace's workers, as its member `userId` sees them. A deleted worker
     * is not among them.
     */
    idsOf(userId: string, workspaceId: string): Promise<ReadonlySet<string>>;
}
