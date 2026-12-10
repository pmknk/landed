import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Block, type CreateBlockInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { BLOCK_QUERY_ROOT, blocksPath } from '../../../entities/block';

/**
 * `POST /api/workspaces/:workspaceId/blocks`: a `201` answers the new block; any refusal throws
 * an ApiError. The block lists are read again.
 */
export function useCreateBlock(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateBlockInput) =>
            apiClient.post(blocksPath(workspaceId), input, Block),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: BLOCK_QUERY_ROOT }),
    });
}
