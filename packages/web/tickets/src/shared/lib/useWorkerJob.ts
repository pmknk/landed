// A small job on a worker that the page follows to its end: "Open on the machine" and "Remove
// worktree" each answer a test run, which is read every second until it is over; `onEnd` is told
// once how it ended.
import { useQuery } from '@tanstack/react-query';
import { isTestRunOver, TestRun } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { useEffect, useRef, useState } from 'react';

const POLL_MS = 1_000;

/** Follows one test run at a time; `follow(id)` starts following a run just created. */
export function useWorkerJob(workspaceId: string, onEnd: (run: TestRun) => void) {
    const api = useApiClient();
    const [runId, setRunId] = useState<string | null>(null);
    const latestOnEnd = useRef(onEnd);
    latestOnEnd.current = onEnd;
    const run = useQuery({
        queryKey: ['testRuns', 'detail', workspaceId, runId ?? ''],
        queryFn: ({ signal }) =>
            api.get(
                `/workspaces/${encodeURIComponent(workspaceId)}/test-runs/${encodeURIComponent(runId ?? '')}`,
                TestRun,
                { signal },
            ),
        enabled: runId !== null,
        refetchInterval: (query) =>
            query.state.data !== undefined && isTestRunOver(query.state.data.state)
                ? false
                : POLL_MS,
    });
    const current = runId === null ? undefined : run.data;
    useEffect(() => {
        if (current === undefined || current.id !== runId || !isTestRunOver(current.state)) return;
        setRunId(null);
        latestOnEnd.current(current);
    }, [current, runId]);
    return { follow: setRunId, following: runId !== null };
}
