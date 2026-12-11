import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TerminalSession, type OpenTerminalInput } from '@landed/contracts';
import { ApiError, useApiClient } from '@landed/web-shell';
import { WORKER_QUERY_ROOT, workerPath } from '../../../entities/worker';

/** What `OpenTerminalInput` needs before the size is known; the size is a first guess. */
export type OpenTerminalRequest = Omit<OpenTerminalInput, 'cols' | 'rows'>;

/** The first size a terminal opens with; the screen sends its own once it is attached. */
const FIRST_SIZE = { cols: 120, rows: 32 } as const;

/**
 * `POST …/workers/:workerId/terminals`: the worker starts a pty in the folder and answers what
 * runs there. The worker's terminals are read again.
 */
export function useOpenTerminal(workspaceId: string, workerId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (request: OpenTerminalRequest) =>
            apiClient.post(
                `${workerPath(workspaceId, workerId)}/terminals`,
                { ...request, ...FIRST_SIZE },
                TerminalSession,
            ),
        onSettled: () => queryClient.invalidateQueries({ queryKey: WORKER_QUERY_ROOT }),
    });
}

/** Why an open failed, as the worker said it (`TerminalOpenFailed`); null for other errors. */
export function openFailureReason(error: unknown): string | null {
    if (!(error instanceof ApiError) || error.code !== 'TerminalOpenFailed') return null;
    const body = error.body;
    if (typeof body === 'object' && body !== null && 'reason' in body) {
        const reason = (body as { reason: unknown }).reason;
        return typeof reason === 'string' ? reason : null;
    }
    return null;
}
