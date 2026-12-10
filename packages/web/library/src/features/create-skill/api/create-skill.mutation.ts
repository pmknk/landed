import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Skill, type CreateSkillInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { SKILL_QUERY_ROOT, skillsPath } from '../../../entities/skill';

/**
 * `POST /api/workspaces/:workspaceId/skills`: a `201` answers the new skill; any refusal throws
 * an ApiError (`409` `SkillFolderTaken` for a folder name another skill has). The skill lists
 * are read again.
 */
export function useCreateSkill(workspaceId: string) {
    const apiClient = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: CreateSkillInput) =>
            apiClient.post(skillsPath(workspaceId), input, Skill),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: SKILL_QUERY_ROOT }),
    });
}
