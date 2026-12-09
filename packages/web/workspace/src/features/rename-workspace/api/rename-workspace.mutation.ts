import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RenamedWorkspace, type RenameWorkspaceInput } from '@landed/contracts';
import { sessionQueries } from '@landed/web-auth';
import { useApiClient } from '@landed/web-shell';

/**
 * `PATCH /api/workspaces/:workspaceId`: a `200` answers the renamed workspace and the caller's
 * role; any refusal throws an ApiError. The session, which carries the workspace's name, is
 * read again before it resolves, so the sidebar and the home show the new name.
 */
export function useRenameWorkspace(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: RenameWorkspaceInput) =>
            apiClient.patch(
                `/workspaces/${encodeURIComponent(workspaceId)}`,
                input,
                RenamedWorkspace,
            ),
        onSuccess: () =>
            queryClient.invalidateQueries({
                queryKey: sessionQueries.currentSession(apiClient).queryKey,
            }),
    });
}
