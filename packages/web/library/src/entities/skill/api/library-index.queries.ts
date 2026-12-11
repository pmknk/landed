import { queryOptions, useQuery } from '@tanstack/react-query';
import { isPendingChange, LibraryIndex, type ItemChange, type ItemKey } from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';

/** The query keys of the library index, to read it again after a write. */
export const LIBRARY_INDEX_ROOT = ['libraryIndex'] as const;

export const libraryIndexQueries = {
    /**
     * `GET /api/workspaces/:workspaceId/library/index`: Landed's changes in repositories
     * through its branches (and, as they come, the agents and instructions found there).
     */
    index: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...LIBRARY_INDEX_ROOT, workspaceId],
            queryFn: ({ signal }) =>
                api.get(
                    `/workspaces/${encodeURIComponent(workspaceId)}/library/index`,
                    LibraryIndex,
                    { signal },
                ),
        }),
};

/** The library index of the workspace. */
export function useLibraryIndex(workspaceId: string) {
    const api = useApiClient();
    return useQuery(libraryIndexQueries.index(api, workspaceId));
}

/** An item's change in a repository, when Landed made one: its branch and pull request. */
export function changeOf(
    changes: readonly ItemChange[] | undefined,
    repositoryId: string,
    item: ItemKey,
): ItemChange | undefined {
    return changes?.find(
        (change) =>
            change.repositoryId === repositoryId &&
            change.item.kind === item.kind &&
            change.item.name === item.name,
    );
}

/** The change, only while it waits in its branch (its pull request open, or none yet). */
export function pendingChangeOf(
    changes: readonly ItemChange[] | undefined,
    repositoryId: string,
    item: ItemKey,
): ItemChange | undefined {
    const change = changeOf(changes, repositoryId, item);
    return change !== undefined && isPendingChange(change) ? change : undefined;
}
