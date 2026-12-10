import { queryOptions } from '@tanstack/react-query';
import { RepositoryList, WorkerList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the worker query keys; every one is keyed under `All`. */
const WorkerQueryKey = {
    All: 'workers',
    List: 'list',
} as const;

/** The root of every worker query key, to invalidate them all at once. */
export const WORKER_QUERY_ROOT = [WorkerQueryKey.All] as const;

/** `/workspaces/:workspaceId/workers`: the workspace's workers, and where new ones are made. */
export const workersPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/workers`;

/** `/workspaces/:workspaceId/workers/:workerId`. */
export const workerPath = (workspaceId: string, workerId: string): string =>
    `${workersPath(workspaceId)}/${encodeURIComponent(workerId)}`;

export const workerQueries = {
    /**
     * `GET /api/workspaces/:workspaceId/workers`: the workspace's workers, newest first. Never
     * a token. Whoever shows it decides how often to read it again (`refetchInterval`).
     */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...WORKER_QUERY_ROOT, WorkerQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(workersPath(workspaceId), WorkerList, { signal }),
        }),
};

/**
 * `GET /api/workspaces/:workspaceId/repositories`, under the projects package's key: where each
 * repository is cloned, to show a worker's folders.
 */
export const workerRepositoriesQuery = (api: ApiClient, workspaceId: string) =>
    queryOptions({
        queryKey: ['repositories', 'list', workspaceId],
        queryFn: ({ signal }) =>
            api.get(`/workspaces/${encodeURIComponent(workspaceId)}/repositories`, RepositoryList, {
                signal,
            }),
    });
