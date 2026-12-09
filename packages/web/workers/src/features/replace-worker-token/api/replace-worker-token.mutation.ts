import { useMutation, useQueryClient } from '@tanstack/react-query';
import { IssuedWorkerToken } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath } from '../../../entities/worker';

/**
 * `POST /api/workspaces/:workspaceId/workers/:workerId/token`: a `200` answers the worker and
 * its new token; the old token stops working at once. Any refusal throws an ApiError.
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
