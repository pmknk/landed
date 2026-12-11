import { queryOptions } from '@tanstack/react-query';
import { Pipeline, PipelineList, PipelineUseList, Project } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the pipeline query keys; every one is keyed under `All`. */
const PipelineQueryKey = {
    All: 'pipelines',
    Detail: 'detail',
    List: 'list',
    One: 'one',
    Uses: 'uses',
} as const;

/** The root of every pipeline query key, to invalidate them all at once. */
export const PIPELINE_QUERY_ROOT = [PipelineQueryKey.All] as const;

/** `/workspaces/:workspaceId/projects/:projectId/pipeline`. */
export const pipelinePath = (workspaceId: string, projectId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/pipeline`;

/** `/workspaces/:workspaceId/projects/:projectId/pipelines`. */
export const pipelinesPath = (workspaceId: string, projectId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/pipelines`;

/** `/workspaces/:workspaceId/projects/:projectId/pipelines/:pipelineId`. */
export const onePipelinePath = (workspaceId: string, projectId: string, pipelineId: string) =>
    `${pipelinesPath(workspaceId, projectId)}/${encodeURIComponent(pipelineId)}`;

/** `/workspaces/:workspaceId/pipeline-uses`. */
export const pipelineUsesPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/pipeline-uses`;

export const pipelineQueries = {
    /** `GET …/projects/:projectId/pipeline`: the saved map, or version 0 with none. */
    detail: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: [...PIPELINE_QUERY_ROOT, PipelineQueryKey.Detail, workspaceId, projectId],
            queryFn: ({ signal }) =>
                api.get(pipelinePath(workspaceId, projectId), Pipeline, { signal }),
        }),
    /** `GET …/projects/:projectId/pipelines`: the project's pipelines and pick rules. */
    list: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: [...PIPELINE_QUERY_ROOT, PipelineQueryKey.List, workspaceId, projectId],
            queryFn: ({ signal }) =>
                api.get(pipelinesPath(workspaceId, projectId), PipelineList, { signal }),
        }),
    /** `GET …/pipelines/:pipelineId`: one pipeline with its map (version 0 with none). */
    one: (api: ApiClient, workspaceId: string, projectId: string, pipelineId: string) =>
        queryOptions({
            queryKey: [
                ...PIPELINE_QUERY_ROOT,
                PipelineQueryKey.One,
                workspaceId,
                projectId,
                pipelineId,
            ],
            queryFn: ({ signal }) =>
                api.get(onePipelinePath(workspaceId, projectId, pipelineId), Pipeline, {
                    signal,
                }),
        }),
    /**
     * `GET …/projects/:projectId`: the project the map belongs to, for its repositories. Keyed
     * as the projects package keys it, so the two share the cache.
     */
    project: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: ['projects', 'detail', workspaceId, projectId],
            queryFn: ({ signal }) =>
                api.get(
                    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
                    Project,
                    { signal },
                ),
        }),
    /** `GET /api/workspaces/:workspaceId/pipeline-uses`: which pipeline blocks use what. */
    uses: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...PIPELINE_QUERY_ROOT, PipelineQueryKey.Uses, workspaceId],
            queryFn: ({ signal }) =>
                api.get(pipelineUsesPath(workspaceId), PipelineUseList, { signal }),
        }),
};
