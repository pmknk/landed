import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { PROJECT_QUERY_ROOT, projectPath, projectQueries } from '../../../entities/project';

/**
 * `DELETE /api/workspaces/:workspaceId/projects/:projectId`: a `204` means it is gone; any
 * refusal throws an ApiError. The project queries are dropped and read again.
 */
export function useDeleteProject(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (projectId: string) => apiClient.delete(projectPath(workspaceId, projectId)),
        onSuccess: (_answer, projectId) => {
            queryClient.removeQueries({
                queryKey: projectQueries.detail(apiClient, workspaceId, projectId).queryKey,
            });
            void queryClient.invalidateQueries({ queryKey: PROJECT_QUERY_ROOT });
        },
    });
}
