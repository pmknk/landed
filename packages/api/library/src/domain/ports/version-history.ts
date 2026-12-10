import type { ItemVersion, LibraryItemKind } from '@landed/contracts';

/** One saved version, as it is recorded. */
export interface VersionEntry {
    readonly kind: LibraryItemKind;
    readonly itemId: string;
    readonly workspaceId: string;
    readonly version: number;
    /** The item's view as saved. */
    readonly snapshot: Record<string, unknown>;
    readonly savedBy: string;
    readonly savedByName: string | null;
    readonly savedAt: Date;
}

/** Every saved version of the library's agents, skills and blocks. */
export interface VersionHistory {
    /** Records a version; recording the same version again keeps the first. */
    record(entry: VersionEntry): Promise<void>;
    /** An item's versions, newest first. */
    list(kind: LibraryItemKind, workspaceId: string, itemId: string): Promise<ItemVersion[]>;
    /** One version of an item, or null. */
    get(
        kind: LibraryItemKind,
        workspaceId: string,
        itemId: string,
        version: number,
    ): Promise<ItemVersion | null>;
}
