import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Block, type UpdateBlockInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { BLOCK_QUERY_ROOT, blockPath, blockQueries } from '../../../entities/block';

/**
 * `PUT /api/workspaces/:workspaceId/blocks/:blockId`: a `200` answers the block as its new
 * version, which replaces the cached one; any refusal throws an ApiError (`409` when someone
 * else saved it first). The block lists are read again.
 */
export function useUpdateBlock(workspaceId: string, blockId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateBlockInput) =>
            apiClient.put(blockPath(workspaceId, blockId), input, Block),
        onSuccess: (block) => {
            queryClient.setQueryData(
                blockQueries.detail(apiClient, workspaceId, blockId).queryKey,
                block,
            );
            void queryClient.invalidateQueries({ queryKey: BLOCK_QUERY_ROOT });
        },
    });
}
