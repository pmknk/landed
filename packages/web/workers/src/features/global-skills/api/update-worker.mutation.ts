import { useMutation, useQueryClient } from '@tanstack/react-query';
import { WorkerSummary, type UpdateWorkerInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath } from '../../../entities/worker';

/**
 * `PATCH /api/workspaces/:workspaceId/workers/:workerId`: changes a worker's settings (whether
 * Landed shows its machine's own Claude skills) and answers the worker; `403` for someone who
 * is neither its creator nor an Owner or an Admin. The list is read again.
 */
export function useUpdateWorker(workspaceId: string, workerId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateWorkerInput) =>
            apiClient.patch(workerPath(workspaceId, workerId), input, WorkerSummary),
        onSettled: () => queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}
