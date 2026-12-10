import { queryOptions } from '@tanstack/react-query';
import { Pipeline, PipelineUseList, Project } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the pipeline query keys; every one is keyed under `All`. */
const PipelineQueryKey = {
    All: 'pipelines',
    Detail: 'detail',
    Uses: 'uses',
} as const;

/** The root of every pipeline query key, to invalidate them all at once. */
export const PIPELINE_QUERY_ROOT = [PipelineQueryKey.All] as const;

/** `/workspaces/:workspaceId/projects/:projectId/pipeline`. */
export const pipelinePath = (workspaceId: string, projectId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/pipeline`;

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
