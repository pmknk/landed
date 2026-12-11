import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TestRun } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { TICKET_QUERY_ROOT, ticketWorktreePath } from '../../../entities/ticket';

/**
 * `POST …/tickets/:number/worktree/remove`: a `removeWorktree` job on the ticket's worker;
 * answers its test run. `409` `TicketBusy` while the ticket runs, `422` `WorkerOffline`.
 */
export function useRemoveTicketWorktree(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () =>
            api.post(`${ticketWorktreePath(workspaceId, projectId, number)}/remove`, {}, TestRun),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT }),
    });
}
