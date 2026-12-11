/** What the run context reads about people, who belong to the identity context. */
export interface People {
    /**
     * The name the user goes by (their email when they set no name), when they are a member
     * of the workspace; null when they are not.
     */
    memberName(userId: string, workspaceId: string): Promise<string | null>;
    /** Whether the user is the workspace's Owner or an Admin. */
    isOwnerOrAdmin(userId: string, workspaceId: string): Promise<boolean>;
}
