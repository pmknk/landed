import { useMutation } from '@tanstack/react-query';
import { CreatedWorkspace, type CreateWorkspaceInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';

/** `POST /api/workspaces`: a 201 answers the new workspace; any refusal throws an ApiError. */
export function useCreateWorkspace() {
    const apiClient = useApiClient();
    return useMutation({
        mutationFn: (input: CreateWorkspaceInput) =>
            apiClient.post('/workspaces', input, CreatedWorkspace),
    });
}
