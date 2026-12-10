import type { Clock, IdGenerator } from '@landed/kernel';
import type { CreateSkillInput, Skill as SkillView } from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Skill } from '../../domain/skill/skill.aggregate';
import { assertEditor } from '../access/library-access';
import { viewOf } from './skill-view';

/**
 * An Owner or an Admin adds a skill to the workspace, blank or imported from a folder. A folder
 * name another skill has is refused with `SkillFolderTaken` (by the repository).
 */
export class CreateSkill {
    constructor(
        private readonly deps: {
            skills: SkillRepository;
            workspaces: Workspaces;
            ids: IdGenerator;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        skill: CreateSkillInput;
    }): Promise<SkillView> {
        await assertEditor(this.deps.workspaces, input, () => new SkillNotFound());
        const skill = Skill.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.skill,
            clock: this.deps.clock,
        });
        await this.deps.skills.add(skill);
        return viewOf(skill);
    }
}
