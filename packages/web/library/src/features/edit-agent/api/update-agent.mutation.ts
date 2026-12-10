import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Agent, type UpdateAgentInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { AGENT_QUERY_ROOT, agentPath, agentQueries } from '../../../entities/agent';

/**
 * `PUT /api/workspaces/:workspaceId/agents/:agentId`: a `200` answers the agent as its new
 * version, which replaces the cached one; any refusal throws an ApiError (`409` when someone
 * else saved it first). The agent lists are read again.
 */
export function useUpdateAgent(workspaceId: string, agentId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateAgentInput) =>
            apiClient.put(agentPath(workspaceId, agentId), input, Agent),
        onSuccess: (agent) => {
            queryClient.setQueryData(
                agentQueries.detail(apiClient, workspaceId, agentId).queryKey,
                agent,
            );
            void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT });
        },
    });
}
