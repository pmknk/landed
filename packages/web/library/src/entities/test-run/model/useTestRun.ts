import { useQuery } from '@tanstack/react-query';
import {
    isTestRunOver,
    TestRunErrorCode,
    type CreateTestRunInput,
    type TestRun,
} from '@landed/contracts';
import { ApiError, useApiClient } from '@landed/web-shell';
import { useState } from 'react';
import { testRunQueries, useCreateTestRun } from '../api/test-run.queries';

const UNPROCESSABLE = 422;

/** Why a test could not start. */
export type TestStartFailure = 'offline' | 'notOnWorker' | 'failed';

/** Why the API refused to start a test, as the panel says it. */
function failureOf(error: unknown): TestStartFailure {
    if (!(error instanceof ApiError) || error.status !== UNPROCESSABLE) return 'failed';
    return error.code === TestRunErrorCode.enum.RepositoryNotOnWorker ? 'notOnWorker' : 'offline';
}

/** Starts a test run and follows it until it is over. */
export function useTestRun(workspaceId: string) {
    const api = useApiClient();
    const create = useCreateTestRun(workspaceId);
    const [runId, setRunId] = useState<string | null>(null);
    const [failure, setFailure] = useState<TestStartFailure | null>(null);
    const run = useQuery({
        ...testRunQueries.detail(api, workspaceId, runId ?? ''),
        enabled: runId !== null,
    });
    const current: TestRun | undefined = runId === null ? undefined : run.data;
    const running =
        create.isPending ||
        (runId !== null && (current === undefined || !isTestRunOver(current.state)));

    const start = (input: CreateTestRunInput) => {
        setFailure(null);
        setRunId(null);
        create.mutate(input, {
            onSuccess: (created) => setRunId(created.id),
            onError: (error) => setFailure(failureOf(error)),
        });
    };
    return { start, run: current, running, failure };
}
