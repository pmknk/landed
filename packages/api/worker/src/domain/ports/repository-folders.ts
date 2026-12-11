/** What the worker context reads about repositories, which belong to the project context. */
export interface RepositoryFolders {
    /** The folders of the workspace's repositories registered for this worker. */
    foldersOn(workspaceId: string, workerId: string): Promise<string[]>;
}
