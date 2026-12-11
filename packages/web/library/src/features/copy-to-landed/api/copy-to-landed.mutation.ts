import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CreateSkillInput, Skill, type LiveSkill, type ReadSkillTarget } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { SKILL_QUERY_ROOT, skillsPath } from '../../../entities/skill';
import { readSkillOnce } from '../../../entities/test-run';
import { createInputOfLiveSkill } from '../model/live-skill-input';

/** Why a copy failed: no readable SKILL.md or a skill Landed cannot keep, or anything else. */
export class CopyFailed extends Error {
    constructor(readonly reason: 'invalid' | 'failed') {
        super(reason);
    }
}

/** One skill to copy: read live already, or where to read it. */
export type CopySource =
    | { readonly live: LiveSkill }
    | { readonly target: ReadSkillTarget; readonly workerId: string };

/**
 * "Copy to Landed": makes Landed skills of Repo or Global skills, one after the other, each
 * read live first when it was not, with folder names the workspace does not have yet.
 * Answers the skills made; a failure stops the rest.
 */
export function useCopyToLanded(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({
            sources,
            takenFolders,
            onCopied,
        }: {
            readonly sources: readonly CopySource[];
            readonly takenFolders: ReadonlySet<string>;
            readonly onCopied?: (count: number) => void;
        }): Promise<Skill[]> => {
            const taken = new Set(takenFolders);
            const made: Skill[] = [];
            for (const source of sources) {
                const live =
                    'live' in source
                        ? source.live
                        : await readSkillOnce(api, workspaceId, source.target, source.workerId);
                const input = await createInputOfLiveSkill(api, workspaceId, live, taken);
                if (input === undefined || !CreateSkillInput.safeParse(input).success) {
                    throw new CopyFailed('invalid');
                }
                const skill = await api.post(skillsPath(workspaceId), input, Skill);
                taken.add(skill.folderName);
                made.push(skill);
                onCopied?.(made.length);
            }
            return made;
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: SKILL_QUERY_ROOT }),
    });
}
