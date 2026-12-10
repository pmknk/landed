import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Repository, type UpdateRepositoryInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PROJECT_QUERY_ROOT } from '../../../entities/project';
import {
    REPOSITORY_QUERY_ROOT,
    repositoryPath,
    repositoryQueries,
} from '../../../entities/repository';

/**
 * `PUT /api/workspaces/:workspaceId/repositories/:repositoryId`: a `200` answers its new
 * version; a refusal throws an ApiError (`409` when someone else saved it first, another
 * repository has the key, or a used key was renamed; `422` `UnknownWorker`).
 */
export function useUpdateRepository(workspaceId: string, repositoryId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateRepositoryInput) =>
            api.put(repositoryPath(workspaceId, repositoryId), input, Repository),
        onSuccess: (repository) => {
            queryClient.setQueryData(
                repositoryQueries.detail(api, workspaceId, repositoryId).queryKey,
                repository,
            );
            void queryClient.invalidateQueries({ queryKey: REPOSITORY_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: PROJECT_QUERY_ROOT });
        },
    });
}

/**
 * `DELETE /api/workspaces/:workspaceId/repositories/:repositoryId`; a used one is refused with
 * `409` `RepositoryInUse`, which lists what uses it.
 */
export function useDeleteRepository(workspaceId: string, repositoryId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => api.delete(repositoryPath(workspaceId, repositoryId)),
        onSuccess: () => {
            queryClient.removeQueries({
                queryKey: repositoryQueries.detail(api, workspaceId, repositoryId).queryKey,
            });
            void queryClient.invalidateQueries({ queryKey: REPOSITORY_QUERY_ROOT });
        },
    });
}
