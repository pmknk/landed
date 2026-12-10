import type { ItemVersion, LibraryItemKind } from '@landed/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { VersionEntry, VersionHistory } from '../../domain/ports/version-history';
import type { LibraryDatabase } from './database';
import { libraryVersions } from './schema';

type Row = typeof libraryVersions.$inferSelect;

const versionOf = (row: Row): ItemVersion => ({
    version: row.version,
    savedAt: row.savedAt.toISOString(),
    savedByName: row.savedByName,
    snapshot: row.snapshot as ItemVersion['snapshot'],
});

/** The version history in Postgres, one row per saved version. */
export class DrizzleVersionHistory implements VersionHistory {
    constructor(private readonly db: LibraryDatabase) {}

    async record(entry: VersionEntry): Promise<void> {
        await this.db
            .insert(libraryVersions)
            .values({
                itemKind: entry.kind,
                itemId: entry.itemId,
                workspaceId: entry.workspaceId,
                version: entry.version,
                snapshot: entry.snapshot,
                savedBy: entry.savedBy,
                savedByName: entry.savedByName,
                savedAt: entry.savedAt,
            })
            .onConflictDoNothing();
    }

    async list(kind: LibraryItemKind, workspaceId: string, itemId: string): Promise<ItemVersion[]> {
        const rows = await this.db
            .select()
            .from(libraryVersions)
            .where(
                and(
                    eq(libraryVersions.itemKind, kind),
                    eq(libraryVersions.workspaceId, workspaceId),
                    eq(libraryVersions.itemId, itemId),
                ),
            )
            .orderBy(desc(libraryVersions.version));
        return rows.map(versionOf);
    }

    async get(
        kind: LibraryItemKind,
        workspaceId: string,
        itemId: string,
        version: number,
    ): Promise<ItemVersion | null> {
        const [row] = await this.db
            .select()
            .from(libraryVersions)
            .where(
                and(
                    eq(libraryVersions.itemKind, kind),
                    eq(libraryVersions.workspaceId, workspaceId),
                    eq(libraryVersions.itemId, itemId),
                    eq(libraryVersions.version, version),
                ),
            );
        return row ? versionOf(row) : null;
    }
}
