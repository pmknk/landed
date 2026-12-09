import { useMutation, useQueryClient } from '@tanstack/react-query';
import { IssuedWorkerToken, type CreateWorkerInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workersPath } from '../../../entities/worker';

/**
 * `POST /api/workspaces/:workspaceId/workers`: a `201` answers the new worker and its token,
 * the only time the token is sent; any refusal throws an ApiError. The worker list is read
 * again, so the new worker shows.
 */
export function useCreateWorker(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateWorkerInput) =>
            apiClient.post(workersPath(workspaceId), input, IssuedWorkerToken),
        // Not awaited: the token shows at once, the list catches up.
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}
