import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketDetail } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT, ticketPath } from '../../../entities/ticket';

/** How a ticket is started: a draft for the first time, or a finished one again. */
export type StartMode = 'start' | 'start-again';

/**
 * `POST …/tickets/:number/start` (a draft; `409` `TicketNotDraft` otherwise) or
 * `…/start-again` (a ticket that is done or stopped; `409` `TicketNotFinished` otherwise):
 * runs it from New ticket on the project's pipeline as it is now; `422` `PipelineNotReady` or
 * `ProjectNeedsWorker` when it cannot run. Tickets and the Inbox are read again.
 */
export function useStartTicket(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (mode: StartMode) =>
            api.post(`${ticketPath(workspaceId, projectId, number)}/${mode}`, {}, TicketDetail),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}

/**
 * `POST …/tickets/:number/run`: runs one of the project's pipelines on a draft or a finished
 * ticket, from When, on the same branch and worktrees; `409` `TicketNotFinished` while it runs,
 * `422` `UnknownPipeline` or `PipelineNotReady`. Tickets and the Inbox are read again.
 */
export function useRunPipeline(workspaceId: string, projectId: string, number: number) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (pipelineId: string) =>
            api.post(
                `${ticketPath(workspaceId, projectId, number)}/run`,
                { pipelineId },
                TicketDetail,
            ),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}
