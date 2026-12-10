import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { AGENT_QUERY_ROOT, agentPath } from '../../../entities/agent';

/**
 * `DELETE /api/workspaces/:workspaceId/agents/:agentId`: a `204` means it is gone; any
 * refusal throws an ApiError. The agent lists are read again.
 */
export function useDeleteAgent(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (agentId: string) => apiClient.delete(agentPath(workspaceId, agentId)),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT });
        },
    });
}
