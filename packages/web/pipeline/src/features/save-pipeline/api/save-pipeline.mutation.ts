import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pipeline, type SavePipelineInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PIPELINE_QUERY_ROOT, pipelinePath, pipelineQueries } from '../../../entities/pipeline';

/**
 * `PUT …/projects/:projectId/pipeline`: a `200` answers the pipeline as its new version, which
 * replaces the cached one; any refusal throws an ApiError (`409` when someone else saved it
 * first, `422` `InvalidPipeline` with its `problems`). The uses are read again.
 */
export function useSavePipeline(workspaceId: string, projectId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SavePipelineInput) =>
            apiClient.put(pipelinePath(workspaceId, projectId), input, Pipeline),
        onSuccess: (pipeline) => {
            queryClient.setQueryData(
                pipelineQueries.detail(apiClient, workspaceId, projectId).queryKey,
                pipeline,
            );
            void queryClient.invalidateQueries({ queryKey: PIPELINE_QUERY_ROOT });
        },
    });
}
