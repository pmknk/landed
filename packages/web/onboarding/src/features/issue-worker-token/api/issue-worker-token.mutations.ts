import { useMutation, useQueryClient } from '@tanstack/react-query';
import { IssuedWorkerToken, type CreateWorkerInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath, workersPath } from '../../../entities/worker';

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

/**
 * `POST /api/workspaces/:workspaceId/workers/:workerId/token`: a `200` answers the worker and
 * its new token; the old token stops working. Any refusal throws an ApiError.
 */
export function useReplaceWorkerToken(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (workerId: string) =>
            apiClient.post(
                `${workerPath(workspaceId, workerId)}/token`,
                undefined,
                IssuedWorkerToken,
            ),
        // Not awaited: the token shows at once, the list catches up.
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}
