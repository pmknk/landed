import { queryOptions } from '@tanstack/react-query';
import { Skill, SkillList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the skill query keys; every one is keyed under `All`. */
const SkillQueryKey = {
    All: 'skills',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every skill query key, to invalidate them all at once. */
export const SKILL_QUERY_ROOT = [SkillQueryKey.All] as const;

/** `/workspaces/:workspaceId/skills`. */
export const skillsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/skills`;

/** `/workspaces/:workspaceId/skills/:skillId`. */
export const skillPath = (workspaceId: string, skillId: string): string =>
    `${skillsPath(workspaceId)}/${encodeURIComponent(skillId)}`;

export const skillQueries = {
    /** `GET /api/workspaces/:workspaceId/skills`: the workspace's skills, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...SKILL_QUERY_ROOT, SkillQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(skillsPath(workspaceId), SkillList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/skills/:skillId`. */
    detail: (api: ApiClient, workspaceId: string, skillId: string) =>
        queryOptions({
            queryKey: [...SKILL_QUERY_ROOT, SkillQueryKey.Detail, workspaceId, skillId],
            queryFn: ({ signal }) => api.get(skillPath(workspaceId, skillId), Skill, { signal }),
        }),
};
