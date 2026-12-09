import type { Workspace } from '../workspace/workspace.aggregate';

/** Stores workspaces with their memberships, guarded by an optimistic version. */
export interface WorkspaceRepository {
    /**
     * Inserts a new workspace or replaces a stored one, storing `version + 1`. Rejects with
     * `ConcurrencyError` when the stored version is not `workspace.version`, and with
     * `WorkspaceWithoutOwner`, writing nothing, when no member is an Owner.
     * A save leaves `workspace.version` as it was loaded (as for users and sessions), so a
     * workspace once saved is stale: load it again before changing and saving it again.
     */
    save(workspace: Workspace): Promise<void>;

    get(id: string): Promise<Workspace | null>;
}
