import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/** `DELETE …/tickets/:number`: deletes a draft; `409` `TicketNotDraft` once it started. */
export function useDeleteDraft(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => api.delete(ticketPath(workspaceId, projectId, number)),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT }),
    });
}
