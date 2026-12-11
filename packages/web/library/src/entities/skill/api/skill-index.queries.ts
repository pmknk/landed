import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import {
    RepositoryList,
    SkillIndex,
    SkillIndexRefresh,
    type RefreshSkillIndexInput,
} from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { SKILL_QUERY_ROOT, skillsPath } from './skill.queries';

/** `/workspaces/:workspaceId/skills/index`. */
const indexPath = (workspaceId: string): string => `${skillsPath(workspaceId)}/index`;

export const skillIndexQueries = {
    /** `GET /api/workspaces/:workspaceId/skills/index`: every Repo and Global skill. */
    index: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...SKILL_QUERY_ROOT, 'index', workspaceId],
            queryFn: ({ signal }) => api.get(indexPath(workspaceId), SkillIndex, { signal }),
        }),
    /**
     * `GET /api/workspaces/:workspaceId/repositories`, under the projects package's key, for a
     * Repo skill's repository key and name.
     */
    repositories: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: ['repositories', 'list', workspaceId],
            queryFn: ({ signal }) =>
                api.get(
                    `/workspaces/${encodeURIComponent(workspaceId)}/repositories`,
                    RepositoryList,
                    { signal },
                ),
        }),
};

/**
 * `POST /api/workspaces/:workspaceId/skills/index/refresh`: reads the index again on the
 * workers (one repository, one machine, or everything). Answers the scans it started.
 */
export function useRefreshSkillIndex(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: RefreshSkillIndexInput) =>
            api.post(`${indexPath(workspaceId)}/refresh`, input, SkillIndexRefresh),
        onSettled: () =>
            queryClient.invalidateQueries({
                queryKey: skillIndexQueries.index(api, workspaceId).queryKey,
            }),
    });
}
