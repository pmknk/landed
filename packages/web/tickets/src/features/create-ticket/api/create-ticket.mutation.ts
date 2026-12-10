import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail, type CreateTicketInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT, ticketsPath } from '../../../entities/ticket';

/**
 * `POST …/projects/:projectId/tickets`: creates the ticket and starts it, or keeps it as a draft;
 * `422` `PipelineNotReady` or `ProjectNeedsWorker` when it cannot run. Tickets and the Inbox are
 * read again.
 */
export function useCreateTicket(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateTicketInput) =>
            api.post(ticketsPath(workspaceId, projectId), input, TicketDetail),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}
