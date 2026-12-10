import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Repository, type CreateRepositoryInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { REPOSITORY_QUERY_ROOT, repositoriesPath } from './repository.queries';

/**
 * `POST /api/workspaces/:workspaceId/repositories`: a `201` answers the new repository; a
 * refusal throws an ApiError (`409` `RepositoryKeyTaken`, `422` `UnknownWorker`).
 */
export function useCreateRepository(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateRepositoryInput) =>
            api.post(repositoriesPath(workspaceId), input, Repository),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: REPOSITORY_QUERY_ROOT }),
    });
}
