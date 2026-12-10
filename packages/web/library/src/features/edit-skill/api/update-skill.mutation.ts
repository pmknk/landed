import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Skill, type UpdateSkillInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { SKILL_QUERY_ROOT, skillPath, skillQueries } from '../../../entities/skill';

/**
 * `PUT /api/workspaces/:workspaceId/skills/:skillId`: a `200` answers the skill as its new
 * version, which replaces the cached one; any refusal throws an ApiError (`409` when someone
 * else saved it first or another skill has the folder name). The skill lists are read again.
 */
export function useUpdateSkill(workspaceId: string, skillId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: UpdateSkillInput) =>
            apiClient.put(skillPath(workspaceId, skillId), input, Skill),
        onSuccess: (skill) => {
            queryClient.setQueryData(
                skillQueries.detail(apiClient, workspaceId, skillId).queryKey,
                skill,
            );
            void queryClient.invalidateQueries({ queryKey: SKILL_QUERY_ROOT });
        },
    });
}
