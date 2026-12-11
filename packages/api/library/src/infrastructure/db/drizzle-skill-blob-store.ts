import { and, eq, inArray } from 'drizzle-orm';
import type { SkillBlobStore } from '../../domain/ports/skill-blob-store';
import type { LibraryDatabase } from './database';
import { skillBlobs } from './schema';

/** Keeps skill files' bytes in Postgres (`bytea`), one row per workspace and SHA-256. */
export class DrizzleSkillBlobStore implements SkillBlobStore {
    constructor(private readonly db: LibraryDatabase) {}

    async put(workspaceId: string, sha256: string, bytes: Uint8Array, at: Date): Promise<void> {
        await this.db
            .insert(skillBlobs)
            .values({
                workspaceId,
                sha256,
                size: bytes.length,
                content: Buffer.from(bytes),
                createdAt: at,
            })
            .onConflictDoNothing();
    }

    async get(workspaceId: string, sha256: string): Promise<Uint8Array | null> {
        const [row] = await this.db
            .select({ content: skillBlobs.content })
            .from(skillBlobs)
            .where(and(eq(skillBlobs.workspaceId, workspaceId), eq(skillBlobs.sha256, sha256)));
        return row === undefined ? null : new Uint8Array(row.content);
    }

    async existing(workspaceId: string, shas: readonly string[]): Promise<Set<string>> {
        if (shas.length === 0) return new Set();
        const rows = await this.db
            .select({ sha256: skillBlobs.sha256 })
            .from(skillBlobs)
            .where(
                and(eq(skillBlobs.workspaceId, workspaceId), inArray(skillBlobs.sha256, [...shas])),
            );
        return new Set(rows.map(({ sha256 }) => sha256));
    }
}
