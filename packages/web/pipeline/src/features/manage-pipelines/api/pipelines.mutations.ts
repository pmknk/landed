import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    Pipeline,
    PipelineList,
    type CreatePipelineInput,
    type SavePickRulesInput,
    type UpdatePipelineInput,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import {
    PIPELINE_QUERY_ROOT,
    onePipelinePath,
    pipelineQueries,
    pipelinesPath,
} from '../../../entities/pipeline';

/** Every change to a project's pipelines reads the pipeline queries again. */
function useRefresh() {
    const queryClient = useQueryClient();
    return () => void queryClient.invalidateQueries({ queryKey: PIPELINE_QUERY_ROOT });
}

/** `POST …/pipelines`: a new pipeline, empty or a copy of another one. */
export function useCreatePipeline(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const refresh = useRefresh();
    return useMutation({
        mutationFn: (input: CreatePipelineInput) =>
            api.post(pipelinesPath(workspaceId, projectId), input, Pipeline),
        onSuccess: refresh,
    });
}

/** `PATCH …/pipelines/:pipelineId`: its name, description and colour. */
export function useUpdatePipeline(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const refresh = useRefresh();
    return useMutation({
        mutationFn: ({ pipelineId, ...input }: UpdatePipelineInput & { pipelineId: string }) =>
            api.patch(onePipelinePath(workspaceId, projectId, pipelineId), input, Pipeline),
        onSuccess: refresh,
    });
}

/** `POST …/pipelines/:pipelineId/default`: makes it the project's default. */
export function useSetDefaultPipeline(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const refresh = useRefresh();
    return useMutation({
        mutationFn: (pipelineId: string) =>
            api.post(
                `${onePipelinePath(workspaceId, projectId, pipelineId)}/default`,
                {},
                PipelineList,
            ),
        onSuccess: (list) => {
            queryClient.setQueryData(
                pipelineQueries.list(api, workspaceId, projectId).queryKey,
                list,
            );
            refresh();
        },
    });
}

/** `DELETE …/pipelines/:pipelineId`. */
export function useDeletePipeline(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const refresh = useRefresh();
    return useMutation({
        mutationFn: (pipelineId: string) =>
            api.delete(onePipelinePath(workspaceId, projectId, pipelineId)),
        onSuccess: refresh,
    });
}

/** `PUT …/pipeline-rules`: the project's pick rules in order. */
export function useSavePickRules(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SavePickRulesInput) =>
            api.put(
                `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/pipeline-rules`,
                input,
                PipelineList,
            ),
        onSuccess: (list) => {
            queryClient.setQueryData(
                pipelineQueries.list(api, workspaceId, projectId).queryKey,
                list,
            );
        },
    });
}
