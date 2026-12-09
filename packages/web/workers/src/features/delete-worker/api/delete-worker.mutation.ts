import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath } from '../../../entities/worker';

/**
 * `DELETE /api/workspaces/:workspaceId/workers/:workerId`: a `204`; the worker's token stops
 * working at once. Any refusal throws an ApiError. The list is read again once it is gone.
 */
export function useDeleteWorker(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (workerId: string) => apiClient.delete(workerPath(workspaceId, workerId)),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}
