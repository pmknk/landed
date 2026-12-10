import { queryOptions } from '@tanstack/react-query';
import { InboxItem, InboxList, type InboxItemType } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the Inbox query keys; every one is keyed under `All`. */
const InboxQueryKey = { All: 'inbox', List: 'list', Detail: 'detail' } as const;

/** The root of every Inbox query key, to invalidate them all at once. */
export const INBOX_QUERY_ROOT = [InboxQueryKey.All] as const;

/** How often the Inbox is read again. */
const INBOX_POLL_MS = 5_000;

/** `/workspaces/:workspaceId/inbox`. */
export const inboxApiPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/inbox`;

/** `/workspaces/:workspaceId/inbox/:itemId`. */
export const inboxItemApiPath = (workspaceId: string, itemId: string): string =>
    `${inboxApiPath(workspaceId)}/${encodeURIComponent(itemId)}`;

export const inboxQueries = {
    /** The open items, newest first, with the counts; one type when it is given. */
    list: (api: ApiClient, workspaceId: string, type?: InboxItemType) =>
        queryOptions({
            queryKey: [...INBOX_QUERY_ROOT, InboxQueryKey.List, workspaceId, type ?? 'all'],
            queryFn: ({ signal }) =>
                api.get(`${inboxApiPath(workspaceId)}${type ? `?type=${type}` : ''}`, InboxList, {
                    signal,
                }),
            refetchInterval: INBOX_POLL_MS,
        }),
    /** One item, open or not. */
    detail: (api: ApiClient, workspaceId: string, itemId: string) =>
        queryOptions({
            queryKey: [...INBOX_QUERY_ROOT, InboxQueryKey.Detail, workspaceId, itemId],
            queryFn: ({ signal }) =>
                api.get(inboxItemApiPath(workspaceId, itemId), InboxItem, { signal }),
        }),
};
