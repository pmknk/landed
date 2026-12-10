import { queryOptions, useMutation } from '@tanstack/react-query';
import { isTestRunOver, WriteHelp, type WriteHelpInput } from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';

/** How often a help that is not over is read again, in milliseconds. */
const POLL_MS = 1_000;

/** `/workspaces/:workspaceId/write-help`. */
export const writeHelpPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/write-help`;

export const writeHelpQueries = {
    /** `GET /api/workspaces/:workspaceId/write-help/:id`, read every second until it is over. */
    detail: (api: ApiClient, workspaceId: string, helpId: string) =>
        queryOptions({
            queryKey: ['writeHelp', 'detail', workspaceId, helpId],
            queryFn: ({ signal }) =>
                api.get(`${writeHelpPath(workspaceId)}/${encodeURIComponent(helpId)}`, WriteHelp, {
                    signal,
                }),
            refetchInterval: (query) =>
                query.state.data !== undefined && isTestRunOver(query.state.data.state)
                    ? false
                    : POLL_MS,
        }),
};

/** `POST /api/workspaces/:workspaceId/write-help`: answers the help, queued on the worker. */
export function useCreateWriteHelp(workspaceId: string) {
    const api = useApiClient();
    return useMutation({
        mutationFn: (input: WriteHelpInput) =>
            api.post(writeHelpPath(workspaceId), input, WriteHelp),
    });
}

/** `POST /api/workspaces/:workspaceId/write-help/:id/cancel`: stops a help that is not over. */
export function useCancelWriteHelp(workspaceId: string) {
    const api = useApiClient();
    return useMutation({
        mutationFn: (helpId: string) =>
            api.post(
                `${writeHelpPath(workspaceId)}/${encodeURIComponent(helpId)}/cancel`,
                {},
                WriteHelp,
            ),
    });
}
