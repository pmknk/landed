import { queryOptions } from '@tanstack/react-query';
import { isTicketFinished, TicketDetail, TicketList, type TicketStatus } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the ticket query keys; every one is keyed under `All`. */
const TicketQueryKey = { All: 'tickets', List: 'list', Detail: 'detail' } as const;

/** The root of every ticket query key, to invalidate them all at once. */
export const TICKET_QUERY_ROOT = [TicketQueryKey.All] as const;

/** How often a ticket that is not over, and a list, are read again. */
export const TICKET_POLL_MS = 3_000;
const LIST_POLL_MS = 5_000;

/** `/workspaces/:workspaceId/projects/:projectId/tickets`. */
export const ticketsPath = (workspaceId: string, projectId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/tickets`;

/** `/workspaces/:workspaceId/projects/:projectId/tickets/:number`. */
export const ticketPath = (workspaceId: string, projectId: string, number: number): string =>
    `${ticketsPath(workspaceId, projectId)}/${number}`;

export const ticketQueries = {
    /** The project's tickets, newest first; one status when it is given. Read every 5 s. */
    list: (api: ApiClient, workspaceId: string, projectId: string, status?: TicketStatus) =>
        queryOptions({
            queryKey: [
                ...TICKET_QUERY_ROOT,
                TicketQueryKey.List,
                workspaceId,
                projectId,
                status ?? 'all',
            ],
            queryFn: ({ signal }) =>
                api.get(
                    `${ticketsPath(workspaceId, projectId)}${status ? `?status=${status}` : ''}`,
                    TicketList,
                    { signal },
                ),
            refetchInterval: LIST_POLL_MS,
        }),
    /** One ticket with its timeline, read every 3 s until it is done or stopped; a draft once. */
    detail: (api: ApiClient, workspaceId: string, projectId: string, number: number) =>
        queryOptions({
            queryKey: [...TICKET_QUERY_ROOT, TicketQueryKey.Detail, workspaceId, projectId, number],
            queryFn: ({ signal }) =>
                api.get(ticketPath(workspaceId, projectId, number), TicketDetail, { signal }),
            refetchInterval: (query) =>
                query.state.data &&
                (isTicketFinished(query.state.data.status) || query.state.data.status === 'draft')
                    ? false
                    : TICKET_POLL_MS,
        }),
};
