import { queryOptions } from '@tanstack/react-query';
import { Memory, MemoryList, MemoryUseList, TicketMemory } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the memory query keys; every one is keyed under `All`. */
const MemoryQueryKey = {
    All: 'memories',
    List: 'list',
    Detail: 'detail',
    Uses: 'uses',
    Ticket: 'ticket',
} as const;

/** The root of every memory query key, to invalidate them all at once. */
export const MEMORY_QUERY_ROOT = [MemoryQueryKey.All] as const;

/** `/workspaces/:workspaceId/memories`. */
export const memoriesPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/memories`;

/** `/workspaces/:workspaceId/memories/:memoryId`. */
export const memoryPath = (workspaceId: string, memoryId: string): string =>
    `${memoriesPath(workspaceId)}/${encodeURIComponent(memoryId)}`;

/** `/workspaces/:workspaceId/memories/tickets/:ticketId`. */
export const ticketMemoryPath = (workspaceId: string, ticketId: string): string =>
    `${memoriesPath(workspaceId)}/tickets/${encodeURIComponent(ticketId)}`;

export const memoryQueries = {
    /** `GET /api/workspaces/:workspaceId/memories`: every memory of the workspace, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...MEMORY_QUERY_ROOT, MemoryQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(memoriesPath(workspaceId), MemoryList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/memories/:memoryId`. */
    detail: (api: ApiClient, workspaceId: string, memoryId: string) =>
        queryOptions({
            queryKey: [...MEMORY_QUERY_ROOT, MemoryQueryKey.Detail, workspaceId, memoryId],
            queryFn: ({ signal }) => api.get(memoryPath(workspaceId, memoryId), Memory, { signal }),
        }),
    /** `GET …/memories/:memoryId/uses`: the runs that had it, newest first. */
    uses: (api: ApiClient, workspaceId: string, memoryId: string) =>
        queryOptions({
            queryKey: [...MEMORY_QUERY_ROOT, MemoryQueryKey.Uses, workspaceId, memoryId],
            queryFn: ({ signal }) =>
                api.get(`${memoryPath(workspaceId, memoryId)}/uses`, MemoryUseList, { signal }),
        }),
    /** `GET …/memories/tickets/:ticketId`: pinned, read and saved on one ticket. */
    ticket: (api: ApiClient, workspaceId: string, ticketId: string) =>
        queryOptions({
            queryKey: [...MEMORY_QUERY_ROOT, MemoryQueryKey.Ticket, workspaceId, ticketId],
            queryFn: ({ signal }) =>
                api.get(ticketMemoryPath(workspaceId, ticketId), TicketMemory, { signal }),
        }),
};
