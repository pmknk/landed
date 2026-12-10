import type { Role } from '@landed/contracts';

/** What the pipeline context reads about workspaces, which belong to the workspace context. */
export interface Workspaces {
    /** The user's role in the workspace; null when they are not a member or it is unknown. */
    roleOf(userId: string, workspaceId: string): Promise<Role | null>;
}
