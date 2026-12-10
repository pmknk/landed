import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/** What a person can do to a ticket from its page. */
export type TicketAction = 'stop' | 'retry';

/**
 * `POST …/tickets/:number/stop` or `…/retry`: stops the ticket, or runs its stuck block again.
 * `409` `TicketFinished` or `TicketNotStuck` when it moved on meanwhile. Tickets and the Inbox
 * are read again.
 */
export function useActOnTicket(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (action: TicketAction) =>
            api.post(`${ticketPath(workspaceId, projectId, number)}/${action}`, {}, TicketDetail),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}
