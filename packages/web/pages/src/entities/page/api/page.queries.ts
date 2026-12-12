import { queryOptions } from '@tanstack/react-query';
import {
    PageContent,
    PageFrameAddress,
    PageList,
    PageReview,
    WorkerPageFolders,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The root of every page query key, to invalidate them all at once. */
export const PAGE_QUERY_ROOT = ['pages'] as const;

/** `/workspaces/:ws/pages`. */
export const pagesPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/pages`;

export const pageApiPath = (workspaceId: string, pageId: string): string =>
    `${pagesPath(workspaceId)}/${encodeURIComponent(pageId)}`;

export const pageQueries = {
    /** The pages the person may see. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...PAGE_QUERY_ROOT, 'list', workspaceId],
            queryFn: ({ signal }) => api.get(pagesPath(workspaceId), PageList, { signal }),
        }),
    /** A worker's allowed folders and the page folders it found. */
    folders: (api: ApiClient, workspaceId: string, workerId: string) =>
        queryOptions({
            queryKey: [...PAGE_QUERY_ROOT, 'folders', workspaceId, workerId],
            queryFn: ({ signal }) =>
                api.get(
                    `/workspaces/${encodeURIComponent(workspaceId)}/workers/${encodeURIComponent(workerId)}/page-folders`,
                    WorkerPageFolders,
                    { signal },
                ),
        }),
    /** The approved version beside the one waiting for approval. */
    review: (api: ApiClient, workspaceId: string, pageId: string) =>
        queryOptions({
            queryKey: [...PAGE_QUERY_ROOT, 'review', workspaceId, pageId],
            queryFn: ({ signal }) =>
                api.get(`${pageApiPath(workspaceId, pageId)}/review`, PageReview, { signal }),
        }),
    /** A frame address of a version; a new one well before it expires. */
    frame: (api: ApiClient, workspaceId: string, pageId: string, pending: boolean) =>
        queryOptions({
            queryKey: [...PAGE_QUERY_ROOT, 'frame', workspaceId, pageId, pending],
            queryFn: ({ signal }) =>
                api.get(
                    `${pageApiPath(workspaceId, pageId)}/frame${pending ? '?version=pending' : ''}`,
                    PageFrameAddress,
                    { signal },
                ),
            staleTime: 30 * 60_000,
        }),
    /** A page made in Landed: its HTML and page.json. */
    content: (api: ApiClient, workspaceId: string, pageId: string) =>
        queryOptions({
            queryKey: [...PAGE_QUERY_ROOT, 'content', workspaceId, pageId],
            queryFn: ({ signal }) =>
                api.get(`${pageApiPath(workspaceId, pageId)}/content`, PageContent, { signal }),
        }),
};
