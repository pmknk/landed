import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Project, type UpdateProjectInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PROJECT_QUERY_ROOT, projectPath, projectQueries } from '../../../entities/project';

/**
 * `PUT /api/workspaces/:workspaceId/projects/:projectId`: a `200` answers the project as its
 * new version, which replaces the cached one; any refusal throws an ApiError (`409` when
 * someone else saved it first or another project has the key, `422` `UnknownWorker`). The
 * project lists are read again.
 */
export function useUpdateProject(workspaceId: string, projectId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateProjectInput) =>
            apiClient.put(projectPath(workspaceId, projectId), input, Project),
        onSuccess: (project) => {
            queryClient.setQueryData(
                projectQueries.detail(apiClient, workspaceId, projectId).queryKey,
                project,
            );
            void queryClient.invalidateQueries({ queryKey: PROJECT_QUERY_ROOT });
        },
    });
}
