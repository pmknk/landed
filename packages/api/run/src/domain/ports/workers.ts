/** Whether a worker is online, as the worker context answers for it. */
export interface Workers {
    /**
     * Whether the workspace's worker is online now, as its member `userId` sees it; throws the
     * worker context's `WorkerNotFound` for a worker of another workspace.
     */
    isOnline(userId: string, workspaceId: string, workerId: string): Promise<boolean>;
}
