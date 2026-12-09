import { and, eq, notInArray, sql } from 'drizzle-orm';
import type { WorkspaceDatabase } from './database';
import { Workspace } from '../../domain/workspace/workspace.aggregate';
import { ConcurrencyError } from '../../domain/workspace.errors';
import type { WorkspaceRepository } from '../../domain/ports/workspace.repository';
import { memberships, workspaces } from './schema';

type Transaction = Parameters<Parameters<WorkspaceDatabase['transaction']>[0]>[0];
type WorkspaceRow = typeof workspaces.$inferSelect;
type MembershipRow = typeof memberships.$inferInsert;

const UNIQUE_VIOLATION = '23505';

/** True when Postgres refused a write for a duplicate key, however Drizzle wrapped the error. */
function isUniqueViolation(error: unknown): boolean {
    for (let current = error; current instanceof Error; current = current.cause) {
        if ('code' in current && current.code === UNIQUE_VIOLATION) return true;
    }
    return false;
}

function toDomain(row: WorkspaceRow, members: readonly MembershipRow[]): Workspace {
    return Workspace.restore({
        id: row.id,
        name: row.name,
        version: row.version,
        memberships: members.map(({ userId, role }) => ({ userId, role })),
    });
}

function toRows(workspace: Workspace): {
    workspace: WorkspaceRow;
    memberships: MembershipRow[];
} {
    return {
        workspace: {
            id: workspace.id,
            name: workspace.name,
            version: workspace.version + 1,
        },
        memberships: workspace.memberships.map(({ userId, role }) => ({
            workspaceId: workspace.id,
            userId,
            role,
        })),
    };
}

/**
 * Stores workspaces in Postgres. Each save is one transaction that moves the stored version
 * from `workspace.version` to the next one, or is refused with `ConcurrencyError`; a
 * workspace without an Owner is refused before anything is written.
 */
export class DrizzleWorkspaceRepository implements WorkspaceRepository {
    constructor(private readonly db: WorkspaceDatabase) {}

    async save(workspace: Workspace): Promise<void> {
        workspace.assertHasOwner();
        const rows = toRows(workspace);
        try {
            await this.db.transaction(async (tx) => {
                if (workspace.version === 0) {
                    await tx.insert(workspaces).values(rows.workspace);
                } else {
                    await this.bumpVersion(tx, workspace.version, rows.workspace);
                    // Removed members go; kept ones keep their row, so when they joined.
                    const kept = rows.memberships.map(({ userId }) => userId);
                    await tx
                        .delete(memberships)
                        .where(
                            and(
                                eq(memberships.workspaceId, workspace.id),
                                kept.length > 0 ? notInArray(memberships.userId, kept) : undefined,
                            ),
                        );
                }
                if (rows.memberships.length > 0) {
                    await tx
                        .insert(memberships)
                        .values(rows.memberships)
                        .onConflictDoUpdate({
                            target: [memberships.workspaceId, memberships.userId],
                            set: { role: sql`excluded.role` },
                        });
                }
            });
        } catch (error) {
            // A duplicate workspace id or membership means another save got there first.
            if (isUniqueViolation(error)) throw new ConcurrencyError();
            throw error;
        }
    }

    async get(id: string): Promise<Workspace | null> {
        const [row] = await this.db.select().from(workspaces).where(eq(workspaces.id, id));
        if (row === undefined) return null;
        const members = await this.db
            .select()
            .from(memberships)
            .where(eq(memberships.workspaceId, id));
        return toDomain(row, members);
    }

    /** Writes the row only if it is still at the version it was loaded at. */
    private async bumpVersion(
        tx: Transaction,
        loadedVersion: number,
        row: WorkspaceRow,
    ): Promise<void> {
        const updated = await tx
            .update(workspaces)
            .set({ name: row.name, version: row.version })
            .where(and(eq(workspaces.id, row.id), eq(workspaces.version, loadedVersion)))
            .returning({ id: workspaces.id });
        if (updated.length === 0) throw new ConcurrencyError();
    }
}
