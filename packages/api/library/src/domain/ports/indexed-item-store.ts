import type { IndexedItem } from '@landed/contracts';

/** The agents and instruction files indexed from repositories and machines. */
export interface IndexedItemStore {
    /** A place's items are now these (a scan read them all). */
    replace(
        workspaceId: string,
        location: IndexedItem['location'],
        placeId: string,
        items: readonly IndexedItem[],
    ): Promise<void>;

    /** Every indexed item of the workspace. */
    list(workspaceId: string): Promise<IndexedItem[]>;
}
