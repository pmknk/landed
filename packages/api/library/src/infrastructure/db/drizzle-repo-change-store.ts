import { ItemKey, PullRequestRef, ItemChangeState, type ItemChange } from '@landed/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { RepoChangeStore } from '../../domain/ports/repo-change-store';
import type { LibraryDatabase } from './database';
import { repoChanges } from './schema';

type Row = typeof repoChanges.$inferSelect;

/** A row as a change; a row Landed cannot read any more (a renamed kind) is left out. */
function changeOf(row: Row): ItemChange | null {
    const item = ItemKey.safeParse({ kind: row.kind, name: row.name });
    const state = ItemChangeState.safeParse(row.state);
    if (!item.success || !state.success) return null;
    const pr = PullRequestRef.safeParse({ url: row.prUrl ?? '', number: row.prNumber });
    return {
        repositoryId: row.repositoryId,
        item: item.data,
        branch: row.branch,
        op: row.op === 'remove' ? 'remove' : 'put',
        state: state.data,
        pr: row.prUrl === null || !pr.success ? null : pr.data,
        workerId: row.workerId,
        commit: row.commit,
        title: row.title,
        updatedAt: row.updatedAt.toISOString(),
    };
}

/** The record of repository changes in Postgres, one row per item of a repository. */
export class DrizzleRepoChangeStore implements RepoChangeStore {
    constructor(private readonly db: LibraryDatabase) {}

    async put(workspaceId: string, change: ItemChange): Promise<void> {
        const values = {
            workspaceId,
            repositoryId: change.repositoryId,
            kind: change.item.kind,
            name: change.item.name,
            branch: change.branch,
            op: change.op,
            state: change.state,
            prUrl: change.pr?.url ?? null,
            prNumber: change.pr?.number ?? null,
            workerId: change.workerId,
            commit: change.commit,
            title: change.title,
            createdAt: new Date(change.updatedAt),
            updatedAt: new Date(change.updatedAt),
        };
        await this.db
            .insert(repoChanges)
            .values(values)
            .onConflictDoUpdate({
                target: [
                    repoChanges.workspaceId,
                    repoChanges.repositoryId,
                    repoChanges.kind,
                    repoChanges.name,
                ],
                set: { ...values, createdAt: undefined },
            });
    }

    async list(workspaceId: string, repositoryId?: string): Promise<ItemChange[]> {
        const rows = await this.db
            .select()
            .from(repoChanges)
            .where(
                repositoryId === undefined
                    ? eq(repoChanges.workspaceId, workspaceId)
                    : and(
                          eq(repoChanges.workspaceId, workspaceId),
                          eq(repoChanges.repositoryId, repositoryId),
                      ),
            )
            .orderBy(desc(repoChanges.updatedAt));
        return rows.flatMap((row) => {
            const change = changeOf(row);
            return change === null ? [] : [change];
        });
    }
}
