import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail, type UpdateTicketInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/**
 * `PUT …/tickets/:number`: a draft's title, description, type and labels; `409`
 * `TicketNotDraft` once it started. Tickets are read again.
 */
export function useEditDraft(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateTicketInput) =>
            api.put(ticketPath(workspaceId, projectId, number), input, TicketDetail),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT }),
    });
}
