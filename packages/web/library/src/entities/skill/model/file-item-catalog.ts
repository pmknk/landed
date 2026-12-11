import { useQuery } from '@tanstack/react-query';
import type { IndexedItem, ItemChange, ItemKey } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { libraryIndexQueries, pendingChangeOf } from '../api/library-index.queries';
import { skillIndexQueries } from '../api/skill-index.queries';

/** The kinds kept as one file: Claude Code agents and instruction files. */
export type FileItemKind = 'agent' | 'instruction';

/**
 * An agent or instruction file in a repository (its main branch, or its `landed/*` branch
 * while a change waits) or in a machine's `~/.claude`, as the index has it.
 */
export interface FileItemRow {
    /** Unique in the catalog, stable across reloads. */
    readonly key: string;
    readonly location: 'repo' | 'global';
    readonly item: ItemKey;
    /** The repository's id or the worker's. */
    readonly placeId: string;
    /** The repository's key (`hortus`) or the worker's name (`MacBook Pro`). */
    readonly placeName: string;
    /** The text the last scan read; empty for a new file only on its branch. */
    readonly content: string;
    readonly skipped: string | null;
    readonly commit: string | null;
    readonly scannedAt: string;
    /** Landed's change of it waiting in a pull request (Repo only). */
    readonly change: ItemChange | undefined;
    /** Only on its branch: a new file whose pull request is not merged yet. */
    readonly pendingOnly: boolean;
}

/** A row's key: `repo:<id>:agent:reviewer`. */
export const fileItemKey = (location: string, placeId: string, item: ItemKey): string =>
    `${location}:${placeId}:${item.kind}:${item.name}`;

/**
 * The Repo and Global agents (or instruction files) the workspace can see, by name: what the
 * index read, plus new ones waiting in their pull requests. Undefined rows while the index
 * loads.
 */
export function useFileItemCatalog(workspaceId: string, kind: FileItemKind) {
    const api = useApiClient();
    const index = useQuery(libraryIndexQueries.index(api, workspaceId));
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const changes = index.data?.changes ?? [];
    const repoKeys = new Map(
        (repositories.data?.repositories ?? []).map((repository) => [
            repository.id,
            repository.key,
        ]),
    );
    const workerNames = new Map(
        (workers.data?.workers ?? []).map((worker) => [worker.id, worker.name]),
    );
    const nameOf = (location: string, placeId: string): string =>
        (location === 'repo' ? repoKeys.get(placeId) : workerNames.get(placeId)) ??
        placeId.slice(0, 8);
    const indexed: IndexedItem[] = (index.data?.items ?? []).filter(
        ({ item }) => item.kind === kind,
    );
    const rows: FileItemRow[] = indexed.map((row) => ({
        key: fileItemKey(row.location, row.placeId, row.item),
        location: row.location,
        item: row.item,
        placeId: row.placeId,
        placeName: nameOf(row.location, row.placeId),
        content: row.content,
        skipped: row.skipped,
        commit: row.commit,
        scannedAt: row.scannedAt,
        change:
            row.location === 'repo' ? pendingChangeOf(changes, row.placeId, row.item) : undefined,
        pendingOnly: false,
    }));
    for (const change of changes) {
        if (change.item.kind !== kind || change.op !== 'put') continue;
        if (change.state !== 'open' && change.state !== 'pushed') continue;
        const key = fileItemKey('repo', change.repositoryId, change.item);
        if (rows.some((row) => row.key === key)) continue;
        rows.push({
            key,
            location: 'repo',
            item: change.item,
            placeId: change.repositoryId,
            placeName: nameOf('repo', change.repositoryId),
            content: '',
            skipped: null,
            commit: change.commit,
            scannedAt: change.updatedAt,
            change,
            pendingOnly: true,
        });
    }
    rows.sort((a, b) => a.item.name.localeCompare(b.item.name));
    return {
        rows: index.data === undefined ? undefined : rows,
        indexQuery: index,
        changes,
    };
}
