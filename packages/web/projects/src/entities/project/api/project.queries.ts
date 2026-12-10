import { queryOptions } from '@tanstack/react-query';
import { Pipeline, Project, ProjectList, repositoryUsesOf } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the project query keys; every one is keyed under `All`. */
const ProjectQueryKey = {
    All: 'projects',
    List: 'list',
    Detail: 'detail',
    RepositoryUses: 'repositoryUses',
} as const;

/** The root of every project query key, to invalidate them all at once. */
export const PROJECT_QUERY_ROOT = [ProjectQueryKey.All] as const;

/** `/workspaces/:workspaceId/projects`. */
export const projectsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/projects`;

/** `/workspaces/:workspaceId/projects/:projectId`. */
export const projectPath = (workspaceId: string, projectId: string): string =>
    `${projectsPath(workspaceId)}/${encodeURIComponent(projectId)}`;

export const projectQueries = {
    /** `GET /api/workspaces/:workspaceId/projects`: the workspace's projects, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...PROJECT_QUERY_ROOT, ProjectQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(projectsPath(workspaceId), ProjectList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/projects/:projectId`. */
    detail: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: [...PROJECT_QUERY_ROOT, ProjectQueryKey.Detail, workspaceId, projectId],
            queryFn: ({ signal }) =>
                api.get(projectPath(workspaceId, projectId), Project, { signal }),
        }),
    /**
     * The blocks of the project's saved pipeline that name a repository
     * (`GET …/projects/:projectId/pipeline`, read for its blocks only).
     */
    repositoryUses: (api: ApiClient, workspaceId: string, projectId: string) =>
        queryOptions({
            queryKey: [
                ...PROJECT_QUERY_ROOT,
                ProjectQueryKey.RepositoryUses,
                workspaceId,
                projectId,
            ],
            queryFn: async ({ signal }) => {
                const pipeline = await api.get(
                    `${projectPath(workspaceId, projectId)}/pipeline`,
                    Pipeline,
                    { signal },
                );
                return pipeline.graph === null ? [] : repositoryUsesOf(pipeline.graph);
            },
        }),
};
