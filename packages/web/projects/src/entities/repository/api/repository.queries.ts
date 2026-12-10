import { queryOptions } from '@tanstack/react-query';
import { Repository, RepositoryList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the repository query keys; every one is keyed under `All`. */
const RepositoryQueryKey = {
    All: 'repositories',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every repository query key, to invalidate them all at once. */
export const REPOSITORY_QUERY_ROOT = [RepositoryQueryKey.All] as const;

/** `/workspaces/:workspaceId/repositories`. */
export const repositoriesPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/repositories`;

/** `/workspaces/:workspaceId/repositories/:repositoryId`. */
export const repositoryPath = (workspaceId: string, repositoryId: string): string =>
    `${repositoriesPath(workspaceId)}/${encodeURIComponent(repositoryId)}`;

export const repositoryQueries = {
    /** `GET /api/workspaces/:workspaceId/repositories`: the workspace's repositories, by key. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...REPOSITORY_QUERY_ROOT, RepositoryQueryKey.List, workspaceId],
            queryFn: ({ signal }) =>
                api.get(repositoriesPath(workspaceId), RepositoryList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/repositories/:repositoryId`. */
    detail: (api: ApiClient, workspaceId: string, repositoryId: string) =>
        queryOptions({
            queryKey: [
                ...REPOSITORY_QUERY_ROOT,
                RepositoryQueryKey.Detail,
                workspaceId,
                repositoryId,
            ],
            queryFn: ({ signal }) =>
                api.get(repositoryPath(workspaceId, repositoryId), Repository, { signal }),
        }),
};
