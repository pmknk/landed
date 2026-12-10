import { queryOptions } from '@tanstack/react-query';
import { Project, ProjectList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the project query keys; every one is keyed under `All`. */
const ProjectQueryKey = {
    All: 'projects',
    List: 'list',
    Detail: 'detail',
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
};
