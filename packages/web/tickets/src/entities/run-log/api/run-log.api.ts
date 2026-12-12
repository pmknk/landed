import { queryOptions } from '@tanstack/react-query';
import { RunLogJob, RunLogPage } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** `…/tickets/:number/run-log`: a ticket's run log. */
export const runLogPath = (workspaceId: string, projectId: string, number: number): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/tickets/${number}/run-log`;

/** The entries after the cursor, oldest first (500 at most; `more` when others follow). */
export const fetchRunLogPage = (
    api: ApiClient,
    path: string,
    after: number,
    signal?: AbortSignal,
): Promise<RunLogPage> => api.get(`${path}?after=${after}`, RunLogPage, { signal });

/** How often a job whose context has not come yet is read again. */
const CONTEXT_POLL_MS = 3_000;

export const runLogQueries = {
    /** What a job started with (inputs, secrets by name, prompt), read until it came. */
    job: (api: ApiClient, workspaceId: string, projectId: string, number: number, jobId: string) =>
        queryOptions({
            queryKey: ['tickets', 'run-log', 'job', workspaceId, projectId, number, jobId],
            queryFn: ({ signal }) =>
                api.get(
                    `${runLogPath(workspaceId, projectId, number)}/jobs/${encodeURIComponent(jobId)}`,
                    RunLogJob,
                    { signal },
                ),
            retry: false,
            refetchInterval: (query) =>
                query.state.data?.context != null ? false : CONTEXT_POLL_MS,
        }),
};
