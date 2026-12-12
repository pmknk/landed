import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/** `PUT …/tickets/:number/pin-agents`: turns "Pin agent versions" on or off. */
export function useSetPinAgents(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (pinAgents: boolean) =>
            api.put(
                `${ticketPath(workspaceId, projectId, number)}/pin-agents`,
                { pinAgents },
                TicketDetail,
            ),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT }),
    });
}
