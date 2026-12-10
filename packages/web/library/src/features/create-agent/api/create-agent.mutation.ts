import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Agent, type CreateAgentInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { AGENT_QUERY_ROOT, agentsPath } from '../../../entities/agent';

/**
 * `POST /api/workspaces/:workspaceId/agents`: a `201` answers the new agent; any refusal throws
 * an ApiError. The agent lists are read again.
 */
export function useCreateAgent(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateAgentInput) =>
            apiClient.post(agentsPath(workspaceId), input, Agent),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT }),
    });
}
