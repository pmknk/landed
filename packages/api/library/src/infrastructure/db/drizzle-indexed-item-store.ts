import { ItemKey, type IndexedItem } from '@landed/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { IndexedItemStore } from '../../domain/ports/indexed-item-store';
import type { LibraryDatabase } from './database';
import { indexedItems } from './schema';

/** Indexed agents and instruction files in Postgres, one row per file of a place. */
export class DrizzleIndexedItemStore implements IndexedItemStore {
    constructor(private readonly db: LibraryDatabase) {}

    async replace(
        workspaceId: string,
        location: IndexedItem['location'],
        placeId: string,
        items: readonly IndexedItem[],
    ): Promise<void> {
        await this.db.transaction(async (tx) => {
            await tx
                .delete(indexedItems)
                .where(
                    and(
                        eq(indexedItems.workspaceId, workspaceId),
                        eq(indexedItems.location, location),
                        eq(indexedItems.placeId, placeId),
                    ),
                );
            if (items.length === 0) return;
            await tx.insert(indexedItems).values(
                items.map((item) => ({
                    workspaceId,
                    location,
                    placeId,
                    kind: item.item.kind,
                    name: item.item.name,
                    content: item.content,
                    skipped: item.skipped,
                    commit: item.commit,
                    scannedAt: new Date(item.scannedAt),
                })),
            );
        });
    }

    async list(workspaceId: string): Promise<IndexedItem[]> {
        const rows = await this.db
            .select()
            .from(indexedItems)
            .where(eq(indexedItems.workspaceId, workspaceId))
            .orderBy(asc(indexedItems.name));
        return rows.flatMap((row) => {
            const item = ItemKey.safeParse({ kind: row.kind, name: row.name });
            if (!item.success || (row.location !== 'repo' && row.location !== 'global')) return [];
            return [
                {
                    location: row.location,
                    placeId: row.placeId,
                    item: item.data,
                    content: row.content,
                    skipped: row.skipped,
                    commit: row.commit,
                    scannedAt: row.scannedAt.toISOString(),
                },
            ];
        });
    }
}
