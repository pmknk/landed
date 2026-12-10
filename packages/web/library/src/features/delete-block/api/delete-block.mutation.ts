import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { AGENT_QUERY_ROOT } from '../../../entities/agent';
import { BLOCK_QUERY_ROOT, blockPath } from '../../../entities/block';

/**
 * `DELETE /api/workspaces/:workspaceId/blocks/:blockId`: a `204` means it is gone; any
 * refusal throws an ApiError. The block and agent lists are read again: agents that called
 * it as a tool no longer list it.
 */
export function useDeleteBlock(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (blockId: string) => apiClient.delete(blockPath(workspaceId, blockId)),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: BLOCK_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT });
        },
    });
}
