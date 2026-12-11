import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pipeline, type SavePipelineInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PIPELINE_QUERY_ROOT, onePipelinePath, pipelineQueries } from '../../../entities/pipeline';

/**
 * `PUT …/pipelines/:pipelineId/graph`: a `200` answers the pipeline as its new version, which
 * replaces the cached one; any refusal throws an ApiError (`409` when someone else saved it
 * first, `422` `InvalidPipeline` with its `problems`). The uses are read again.
 */
export function useSavePipeline(workspaceId: string, projectId: string, pipelineId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SavePipelineInput) =>
            apiClient.put(
                `${onePipelinePath(workspaceId, projectId, pipelineId)}/graph`,
                input,
                Pipeline,
            ),
        onSuccess: (pipeline) => {
            queryClient.setQueryData(
                pipelineQueries.one(apiClient, workspaceId, projectId, pipelineId).queryKey,
                pipeline,
            );
            void queryClient.invalidateQueries({ queryKey: PIPELINE_QUERY_ROOT });
        },
    });
}
