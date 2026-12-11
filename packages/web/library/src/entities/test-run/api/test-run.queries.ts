import { queryOptions, useMutation } from '@tanstack/react-query';
import {
    isTestRunOver,
    LIVE_SKILL_DATA,
    LiveSkill,
    ProjectList,
    RepositoryList,
    TestRun,
    TestRunState,
    type CreateTestRunInput,
    type ReadSkillTarget,
} from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';

/** How often a test run that is not over is read again, in milliseconds. */
const POLL_MS = 1_000;

/** `/workspaces/:workspaceId/test-runs`. */
export const testRunsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/test-runs`;

export const testRunQueries = {
    /**
     * `GET /api/workspaces/:workspaceId/test-runs/:id`, read every second until the run is
     * over.
     */
    detail: (api: ApiClient, workspaceId: string, testRunId: string) =>
        queryOptions({
            queryKey: ['testRuns', 'detail', workspaceId, testRunId],
            queryFn: ({ signal }) =>
                api.get(`${testRunsPath(workspaceId)}/${encodeURIComponent(testRunId)}`, TestRun, {
                    signal,
                }),
            refetchInterval: (query) =>
                query.state.data !== undefined && isTestRunOver(query.state.data.state)
                    ? false
                    : POLL_MS,
        }),
    /**
     * `GET /api/workspaces/:workspaceId/projects`, under the projects package's key, so a test
     * can run in a project's folder.
     */
    projects: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: ['projects', 'list', workspaceId],
            queryFn: ({ signal }) =>
                api.get(`/workspaces/${encodeURIComponent(workspaceId)}/projects`, ProjectList, {
                    signal,
                }),
        }),
    /**
     * `GET /api/workspaces/:workspaceId/repositories`, under the projects package's key, for
     * the repositories a project starts with and the workers they are on.
     */
    repositories: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: ['repositories', 'list', workspaceId],
            queryFn: ({ signal }) =>
                api.get(
                    `/workspaces/${encodeURIComponent(workspaceId)}/repositories`,
                    RepositoryList,
                    { signal },
                ),
        }),
};

/** `POST /api/workspaces/:workspaceId/test-runs`: answers the test run, queued. */
export function useCreateTestRun(workspaceId: string) {
    const api = useApiClient();
    return useMutation({
        mutationFn: (input: CreateTestRunInput) =>
            api.post(testRunsPath(workspaceId), input, TestRun),
    });
}

/**
 * Reads a Repo or Global skill's folder on a worker and waits for the answer (`readSkill`),
 * reading the test run every second, for at most `timeoutMs`. Throws when it fails.
 */
export async function readSkillOnce(
    api: ApiClient,
    workspaceId: string,
    target: ReadSkillTarget,
    workerId: string,
    timeoutMs = 120_000,
): Promise<LiveSkill> {
    const created = await api.post(
        testRunsPath(workspaceId),
        { kind: 'readSkill', workerId, projectId: null, target } satisfies CreateTestRunInput,
        TestRun,
    );
    const until = Date.now() + timeoutMs;
    for (;;) {
        const run = await api.get(
            `${testRunsPath(workspaceId)}/${encodeURIComponent(created.id)}`,
            TestRun,
        );
        if (isTestRunOver(run.state)) {
            const skill = LiveSkill.safeParse(run.data?.[LIVE_SKILL_DATA]);
            if (run.state === TestRunState.enum.finished && skill.success) return skill.data;
            throw new Error(run.error ?? 'The worker could not read the skill.');
        }
        if (Date.now() > until) throw new Error('The worker did not answer in time.');
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
}
