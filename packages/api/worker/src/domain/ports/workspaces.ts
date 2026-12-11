/** What the worker context reads about workspaces, which belong to the workspace context. */
export interface Workspaces {
    /** Whether the user is a member of the workspace; false for a workspace that is unknown. */
    isMember(userId: string, workspaceId: string): Promise<boolean>;

    /** Whether the user is the workspace's Owner or one of its Admins. */
    isOwnerOrAdmin(userId: string, workspaceId: string): Promise<boolean>;

    /** The workspace's name; null when the workspace is unknown. */
    nameOf(workspaceId: string): Promise<string | null>;
}
