import { queryOptions } from '@tanstack/react-query';
import { TicketWorktreeAnswer } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import { TICKET_QUERY_ROOT, ticketPath } from './ticket.queries';

/** How often the ticket's folder is read again while the page is open. */
const WORKTREE_POLL_MS = 5_000;
/** While a removal runs on the worker. */
const REMOVING_POLL_MS = 1_500;

/** `…/tickets/:number/worktree`. */
export const ticketWorktreePath = (workspaceId: string, projectId: string, number: number) =>
    `${ticketPath(workspaceId, projectId, number)}/worktree`;

export const ticketWorktreeQueries = {
    /** Where the ticket's work lives on its worker, as the worker last reported it. */
    detail: (api: ApiClient, workspaceId: string, projectId: string, number: number) =>
        queryOptions({
            queryKey: [...TICKET_QUERY_ROOT, 'worktree', workspaceId, projectId, number],
            queryFn: ({ signal }) =>
                api.get(ticketWorktreePath(workspaceId, projectId, number), TicketWorktreeAnswer, {
                    signal,
                }),
            refetchInterval: (query) =>
                query.state.data?.worktree?.removing ? REMOVING_POLL_MS : WORKTREE_POLL_MS,
        }),
};
