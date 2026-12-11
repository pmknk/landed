import type { ItemChange } from '@landed/contracts';

/** Landed's record of the changes it made to items in repositories, one per item. */
export interface RepoChangeStore {
    /** The item's change is now this one (a new write replaces the last). */
    put(workspaceId: string, change: ItemChange): Promise<void>;

    /** Every change of the workspace, or of one repository, newest first. */
    list(workspaceId: string, repositoryId?: string): Promise<ItemChange[]>;
}
