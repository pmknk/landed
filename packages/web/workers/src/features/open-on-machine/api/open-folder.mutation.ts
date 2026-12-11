import { useMutation, useQuery } from '@tanstack/react-query';
import { isTestRunOver, TestRun, type OpenFolderApp } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { useEffect, useRef, useState } from 'react';

const testRunsPath = (workspaceId: string) =>
    `/workspaces/${encodeURIComponent(workspaceId)}/test-runs`;

/**
 * `POST …/test-runs` with `openFolder`: the worker opens the folder in the app on its machine
 * (only a path inside `<landed home>` or one of its repository folders). Answers the test run.
 */
export function useOpenFolderOnWorker(workspaceId: string, workerId: string) {
    const api = useApiClient();
    return useMutation({
        mutationFn: (open: { app: OpenFolderApp; path: string }) =>
            api.post(
                testRunsPath(workspaceId),
                { kind: 'openFolder', workerId, projectId: null, open },
                TestRun,
            ),
    });
}

/** Follows one test run every second until it is over; `onEnd` is told once how it ended. */
export function useFollowTestRun(workspaceId: string, onEnd: (run: TestRun) => void) {
    const api = useApiClient();
    const [runId, setRunId] = useState<string | null>(null);
    const latestOnEnd = useRef(onEnd);
    latestOnEnd.current = onEnd;
    const run = useQuery({
        queryKey: ['testRuns', 'detail', workspaceId, runId ?? ''],
        queryFn: ({ signal }) =>
            api.get(`${testRunsPath(workspaceId)}/${encodeURIComponent(runId ?? '')}`, TestRun, {
                signal,
            }),
        enabled: runId !== null,
        refetchInterval: (query) =>
            query.state.data !== undefined && isTestRunOver(query.state.data.state) ? false : 1_000,
    });
    const current = runId === null ? undefined : run.data;
    useEffect(() => {
        if (current === undefined || current.id !== runId || !isTestRunOver(current.state)) return;
        setRunId(null);
        latestOnEnd.current(current);
    }, [current, runId]);
    return { follow: setRunId, following: runId !== null };
}
