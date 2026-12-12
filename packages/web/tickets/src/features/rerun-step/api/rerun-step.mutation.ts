import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail, type RerunMode } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/** What a person asks: the block (none for the one the ticket is at), how, and their note. */
export interface RerunRequest {
    readonly nodeId: string | null;
    readonly mode: RerunMode;
    readonly note: string;
}

/**
 * `POST …/tickets/:number/restart-step` (no block) or `…/run-from` (a block): stops what runs
 * now and runs the block again. `409` `StepCannotRun` when the ticket moved on meanwhile.
 * Tickets and the Inbox are read again.
 */
export function useRerunStep(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ nodeId, mode, note }: RerunRequest) =>
            nodeId === null
                ? api.post(
                      `${ticketPath(workspaceId, projectId, number)}/restart-step`,
                      { mode, note },
                      TicketDetail,
                  )
                : api.post(
                      `${ticketPath(workspaceId, projectId, number)}/run-from`,
                      { nodeId, mode, note },
                      TicketDetail,
                  ),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}
