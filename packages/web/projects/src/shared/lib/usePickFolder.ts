// "Choose folder": asks a worker to show its machine's folder dialog (a `pickFolder` test run),
// follows it until the person picked a folder or gave up, and hands the result on once.
import { useMutation, useQuery } from '@tanstack/react-query';
import {
    isTestRunOver,
    TestRun,
    TestRunKind,
    TestRunState,
    type FolderPick,
} from '@landed/contracts';
import { ApiError, desktopBridge, useApiClient } from '@landed/web-shell';
import { useEffect, useRef, useState } from 'react';

/** How often the pick is read while the dialog is open, in milliseconds. */
const POLL_MS = 1_000;
const UNPROCESSABLE = 422;

const testRunsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/test-runs`;

/**
 * How a "Choose folder" ended, besides a folder picked: the worker went offline before it
 * started (`offline`), or the dialog could not be shown or the worker stopped (`failed`, with
 * the worker's error when it gave one).
 */
export type PickFolderEnd =
    | { readonly kind: 'pick'; readonly pick: FolderPick }
    | { readonly kind: 'offline' }
    | { readonly kind: 'failed'; readonly error: string | null };

/**
 * Starts a folder dialog on a worker and follows it; `onEnd` is told once how it ended, unless
 * the person cancelled it here.
 */
export function usePickFolder(workspaceId: string, onEnd: (end: PickFolderEnd) => void) {
    const api = useApiClient();
    const [runId, setRunId] = useState<string | null>(null);
    const told = useRef<string | null>(null);
    const latestOnEnd = useRef(onEnd);
    latestOnEnd.current = onEnd;

    const create = useMutation({
        mutationFn: (workerId: string) =>
            api.post(
                testRunsPath(workspaceId),
                { kind: TestRunKind.enum.pickFolder, workerId, projectId: null },
                TestRun,
            ),
    });
    const cancelRun = useMutation({
        mutationFn: (testRunId: string) =>
            api.post(
                `${testRunsPath(workspaceId)}/${encodeURIComponent(testRunId)}/cancel`,
                {},
                TestRun,
            ),
    });
    const run = useQuery({
        queryKey: ['testRuns', 'detail', workspaceId, runId ?? ''],
        queryFn: ({ signal }) =>
            api.get(`${testRunsPath(workspaceId)}/${encodeURIComponent(runId ?? '')}`, TestRun, {
                signal,
            }),
        enabled: runId !== null,
        refetchInterval: (query) =>
            query.state.data !== undefined && isTestRunOver(query.state.data.state)
                ? false
                : POLL_MS,
    });

    const current = runId === null ? undefined : run.data;
    useEffect(() => {
        if (current === undefined || !isTestRunOver(current.state) || told.current === current.id) {
            return;
        }
        told.current = current.id;
        setRunId(null);
        if (current.state === TestRunState.enum.cancelled) return;
        if (current.state === TestRunState.enum.finished && current.folderPick !== null) {
            latestOnEnd.current({ kind: 'pick', pick: current.folderPick });
        } else {
            latestOnEnd.current({ kind: 'failed', error: current.error });
        }
    }, [current]);

    const [nativeOpen, setNativeOpen] = useState(false);

    /**
     * Landed Desktop, for a worker on this computer: the app's own folder dialog, read with git
     * like the worker would, with no job in between.
     */
    const pickHere = async (workerId: string): Promise<boolean> => {
        const bridge = desktopBridge();
        if (bridge === null) return false;
        const local = await bridge.workers.list().catch(() => []);
        if (!local.some((worker) => worker.workerId === workerId)) return false;
        setNativeOpen(true);
        try {
            latestOnEnd.current({ kind: 'pick', pick: await bridge.pickRepositoryFolder() });
        } catch {
            latestOnEnd.current({ kind: 'failed', error: null });
        } finally {
            setNativeOpen(false);
        }
        return true;
    };

    const start = (workerId: string) => {
        if (create.isPending || runId !== null || nativeOpen) return;
        void pickHere(workerId).then((picked) => {
            if (!picked) startOnWorker(workerId);
        });
    };

    const startOnWorker = (workerId: string) => {
        create.mutate(workerId, {
            onSuccess: (created) => setRunId(created.id),
            onError: (error) =>
                latestOnEnd.current(
                    error instanceof ApiError && error.status === UNPROCESSABLE
                        ? { kind: 'offline' }
                        : { kind: 'failed', error: null },
                ),
        });
    };

    /** Stops waiting, and closes the dialog on the worker. */
    const cancel = () => {
        if (runId === null) return;
        told.current = runId;
        cancelRun.mutate(runId);
        setRunId(null);
    };

    return { start, cancel, waiting: create.isPending || runId !== null || nativeOpen };
}
