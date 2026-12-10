import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { AgentList, TicketDetail, type CreateTaskInput } from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT } from '../../../entities/ticket';

/** `/workspaces/:workspaceId/tasks`. */
const tasksPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/tasks`;

/**
 * `GET /api/workspaces/:workspaceId/agents`, to pick a task's agent; keyed as the library keys
 * it, so both read one cache.
 */
export const taskAgentsQuery = (api: ApiClient, workspaceId: string) =>
    queryOptions({
        queryKey: ['agents', 'list', workspaceId],
        queryFn: ({ signal }) =>
            api.get(`/workspaces/${encodeURIComponent(workspaceId)}/agents`, AgentList, {
                signal,
            }),
    });

/**
 * `POST …/tasks`: starts an agent on a task in a project; `404` `AgentNotFound`, `422`
 * `ProjectNeedsWorker`. Tickets and the Inbox are read again.
 */
export function useCreateTask(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateTaskInput) =>
            api.post(tasksPath(workspaceId), input, TicketDetail),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
        },
    });
}
