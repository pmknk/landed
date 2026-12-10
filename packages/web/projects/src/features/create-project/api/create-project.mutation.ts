import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Project, type CreateProjectInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PROJECT_QUERY_ROOT, projectsPath } from '../../../entities/project';

/**
 * `POST /api/workspaces/:workspaceId/projects`: a `201` answers the new project; any refusal
 * throws an ApiError (`409` `ProjectKeyTaken`, `422` `UnknownWorker`). The project lists are
 * read again.
 */
export function useCreateProject(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateProjectInput) =>
            apiClient.post(projectsPath(workspaceId), input, Project),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: PROJECT_QUERY_ROOT }),
    });
}
