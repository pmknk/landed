import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    TestCase,
    TestRun,
    type CreateTestInput,
    type StartTestsRunInput,
    type UpdateTestInput,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { TEST_QUERY_ROOT, testPath, testsPath } from './test.queries';

/** Every write of a test, each refreshing the test queries once it is done. */
export function useTestMutations(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: TEST_QUERY_ROOT });
    const create = useMutation({
        mutationFn: (input: CreateTestInput) => api.post(testsPath(workspaceId), input, TestCase),
        onSuccess: refresh,
    });
    const update = useMutation({
        mutationFn: ({ id, input }: { readonly id: string; readonly input: UpdateTestInput }) =>
            api.put(testPath(workspaceId, id), input, TestCase),
        onSuccess: refresh,
    });
    const remove = useMutation({
        mutationFn: (testId: string) => api.delete(testPath(workspaceId, testId)),
        onSuccess: refresh,
    });
    const decideDraft = useMutation({
        mutationFn: ({ id, accept }: { readonly id: string; readonly accept: boolean }) =>
            api.post(`${testPath(workspaceId, id)}/${accept ? 'accept' : 'reject'}`, {}, TestCase),
        onSuccess: refresh,
    });
    const decideRevision = useMutation({
        mutationFn: async ({ id, accept }: { readonly id: string; readonly accept: boolean }) => {
            const path = `${testsPath(workspaceId)}/revisions/${encodeURIComponent(id)}`;
            if (accept) await api.post(`${path}/accept`, {}, TestCase);
            else await api.post(`${path}/reject`, {});
        },
        onSuccess: refresh,
    });
    const copy = useMutation({
        mutationFn: (testId: string) =>
            api.post(
                `${testsPath(workspaceId)}/machine/${encodeURIComponent(testId)}/copy`,
                {},
                TestCase,
            ),
        onSuccess: refresh,
    });
    const run = useMutation({
        mutationFn: (input: StartTestsRunInput) =>
            api.post(`${testsPath(workspaceId)}/runs`, input, TestRun),
    });
    return { create, update, remove, decideDraft, decideRevision, copy, run };
}
