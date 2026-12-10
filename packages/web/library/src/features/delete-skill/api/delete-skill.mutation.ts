import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { AGENT_QUERY_ROOT } from '../../../entities/agent';
import { SKILL_QUERY_ROOT, skillPath } from '../../../entities/skill';

/**
 * `DELETE /api/workspaces/:workspaceId/skills/:skillId`: a `204` means it is gone; any
 * refusal throws an ApiError. The agent and skill lists are read again.
 */
export function useDeleteSkill(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (skillId: string) => apiClient.delete(skillPath(workspaceId, skillId)),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: SKILL_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT });
        },
    });
}
