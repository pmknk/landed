import type { Clock } from '@landed/kernel';
import {
    isPendingChange,
    sameItem,
    type BranchPrStatus,
    type LibraryIndex,
    type ItemChange,
    type RepoWriteResult,
} from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { IndexedItemStore } from '../../domain/ports/indexed-item-store';
import type { RepoChangeStore } from '../../domain/ports/repo-change-store';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';

/**
 * Landed's record of the items it changed in repositories through their `landed/*` branches:
 * written when a `writeRepo` job finishes, its pull requests' states read again by `prStatus`
 * jobs. Called by Landed itself with the job's workspace and repository, never by a person.
 */
export class RepoChanges {
    constructor(private readonly deps: { changes: RepoChangeStore; clock: Clock }) {}

    /**
     * A write finished: the item's change is now this branch, its head and its pull request
     * (`open`), or the branch alone (`pushed`).
     */
    async recordWrite(input: {
        workspaceId: string;
        repositoryId: string;
        workerId: string;
        result: RepoWriteResult;
        title: string;
    }): Promise<void> {
        const { result } = input;
        if (!result.pushed) return;
        await this.deps.changes.put(input.workspaceId, {
            repositoryId: input.repositoryId,
            item: result.item,
            branch: result.branch,
            op: result.removed ? 'remove' : 'put',
            state: result.pr === null ? 'pushed' : 'open',
            pr: result.pr,
            workerId: input.workerId,
            commit: result.commit,
            title: input.title,
            updatedAt: this.deps.clock.now().toISOString(),
        });
    }

    /**
     * The pull requests' states as a `prStatus` read them; a branch it could not tell about
     * keeps its state. Answers whether a change became merged.
     */
    async recordStatus(input: {
        workspaceId: string;
        repositoryId: string;
        prs: readonly BranchPrStatus[];
    }): Promise<{ merged: boolean }> {
        const changes = await this.deps.changes.list(input.workspaceId, input.repositoryId);
        let merged = false;
        for (const change of changes) {
            const read = input.prs.find(({ branch }) => branch === change.branch);
            if (read === undefined || read.state === null || read.state === change.state) continue;
            // A branch pushed without a pull request has none to read yet.
            if (change.state === 'pushed' && read.state !== 'merged' && read.pr === null) continue;
            if (read.state === 'merged' && isPendingChange(change)) merged = true;
            await this.deps.changes.put(input.workspaceId, {
                ...change,
                state: read.state,
                pr: read.pr ?? change.pr,
                updatedAt: this.deps.clock.now().toISOString(),
            });
        }
        return { merged };
    }

    /** The repository's changes still waiting in their branches. */
    async pending(input: { workspaceId: string; repositoryId: string }): Promise<ItemChange[]> {
        return (await this.deps.changes.list(input.workspaceId, input.repositoryId)).filter(
            isPendingChange,
        );
    }
}

/** What the library knows of every place besides Landed, for any member. */
export class GetLibraryIndex {
    constructor(
        private readonly deps: {
            changes: RepoChangeStore;
            items: IndexedItemStore;
            workspaces: Workspaces;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<LibraryIndex> {
        await assertMember(this.deps.workspaces, input, () => new SkillNotFound());
        const changes = await this.deps.changes.list(input.workspaceId);
        const items = await this.deps.items.list(input.workspaceId);
        return { changes: dedupe(changes), items };
    }
}

/** One change per item of a repository (the store keeps one; this guards a reader's view). */
function dedupe(changes: readonly ItemChange[]): ItemChange[] {
    return changes.filter(
        (change, index) =>
            changes.findIndex(
                (other) =>
                    other.repositoryId === change.repositoryId && sameItem(other.item, change.item),
            ) === index,
    );
}
