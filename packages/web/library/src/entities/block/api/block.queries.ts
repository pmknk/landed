import { queryOptions } from '@tanstack/react-query';
import { Block, BlockList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the block query keys; every one is keyed under `All`. */
const BlockQueryKey = {
    All: 'blocks',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every block query key, to invalidate them all at once. */
export const BLOCK_QUERY_ROOT = [BlockQueryKey.All] as const;

/** `/workspaces/:workspaceId/blocks`. */
export const blocksPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/blocks`;

/** `/workspaces/:workspaceId/blocks/:blockId`. */
export const blockPath = (workspaceId: string, blockId: string): string =>
    `${blocksPath(workspaceId)}/${encodeURIComponent(blockId)}`;

export const blockQueries = {
    /** `GET /api/workspaces/:workspaceId/blocks`: the workspace's blocks, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...BLOCK_QUERY_ROOT, BlockQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(blocksPath(workspaceId), BlockList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/blocks/:blockId`. */
    detail: (api: ApiClient, workspaceId: string, blockId: string) =>
        queryOptions({
            queryKey: [...BLOCK_QUERY_ROOT, BlockQueryKey.Detail, workspaceId, blockId],
            queryFn: ({ signal }) => api.get(blockPath(workspaceId, blockId), Block, { signal }),
        }),
};
