import {
    GLOBAL_WRITE_DATA,
    GlobalWriteResult,
    isTestRunOver,
    REPO_WRITE_DATA,
    RepoWriteResult,
    TestRun,
    TestRunState,
    type CreateTestRunInput,
    type WriteItemSpec,
    type WriteRepoSpec,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';
import type { z } from 'zod';
import { testRunsPath } from '../api/test-run.queries';

/** How often a job is read again while it runs, in milliseconds. */
const POLL_MS = 1_000;

/** A job on a worker that failed, with the worker's reason. */
export class ItemJobFailed extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ItemJobFailed';
    }
}

/**
 * Starts a library job on a worker (a test run) and waits until it is over, reading it every
 * second for at most `timeoutMs`, with its status line as it goes. Answers what it finished
 * with under `dataKey`, read with `schema`; throws `ItemJobFailed` with the worker's reason.
 */
export async function runItemJob<T>(
    api: ApiClient,
    workspaceId: string,
    input: CreateTestRunInput,
    dataKey: string,
    schema: z.ZodType<T>,
    options: { readonly onStatus?: (line: string) => void; readonly timeoutMs?: number } = {},
): Promise<T> {
    const created = await api.post(testRunsPath(workspaceId), input, TestRun);
    const until = Date.now() + (options.timeoutMs ?? 180_000);
    for (;;) {
        const run = await api.get(
            `${testRunsPath(workspaceId)}/${encodeURIComponent(created.id)}`,
            TestRun,
        );
        if (run.statusLine) options.onStatus?.(run.statusLine);
        if (isTestRunOver(run.state)) {
            const data = schema.safeParse(run.data?.[dataKey]);
            if (run.state === TestRunState.enum.finished && data.success) return data.data;
            throw new ItemJobFailed(
                run.error ?? run.logTail.at(-1) ?? 'The worker could not do it.',
            );
        }
        if (Date.now() > until) throw new ItemJobFailed('The worker did not answer in time.');
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
}

/**
 * Writes (or removes) an item in a repository on its `landed/*` branch on a worker with a
 * folder of it, and opens or updates its pull request (`writeRepo`).
 */
export function writeRepoItem(
    api: ApiClient,
    workspaceId: string,
    place: { readonly repositoryId: string; readonly workerId: string },
    write: WriteRepoSpec,
    onStatus?: (line: string) => void,
): Promise<RepoWriteResult> {
    return runItemJob(
        api,
        workspaceId,
        {
            kind: 'writeRepo',
            workerId: place.workerId,
            projectId: null,
            repositoryId: place.repositoryId,
            write,
        },
        REPO_WRITE_DATA,
        RepoWriteResult,
        { onStatus },
    );
}

/**
 * Writes (or removes, with `files: null`) an item in `~/.claude` on a worker's own machine,
 * atomically (`writeGlobal`). Only after the person confirmed the worker and the path.
 */
export function writeGlobalItem(
    api: ApiClient,
    workspaceId: string,
    workerId: string,
    write: WriteItemSpec,
    onStatus?: (line: string) => void,
): Promise<GlobalWriteResult> {
    return runItemJob(
        api,
        workspaceId,
        { kind: 'writeGlobal', workerId, projectId: null, write },
        GLOBAL_WRITE_DATA,
        GlobalWriteResult,
        { onStatus },
    );
}
