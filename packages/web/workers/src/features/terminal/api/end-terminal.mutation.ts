import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath } from '../../../entities/worker';

/**
 * `DELETE …/workers/:workerId/terminals/:sessionId`: ends the session; the worker kills its pty.
 * The worker's terminals are read again.
 */
export function useEndTerminal(workspaceId: string, workerId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (sessionId: string) =>
            apiClient.delete(
                `${workerPath(workspaceId, workerId)}/terminals/${encodeURIComponent(sessionId)}`,
            ),
        onSettled: () => queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}
