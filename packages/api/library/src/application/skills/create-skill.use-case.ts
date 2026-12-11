import type { Clock, IdGenerator } from '@landed/kernel';
import type { CreateSkillInput, Skill as SkillView } from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Skill } from '../../domain/skill/skill.aggregate';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { viewOf } from './skill-view';

/**
 * An Owner or an Admin adds a skill to the workspace, blank, imported from a folder or from a
 * repository (copied, or linked with its `source`). A folder
 * name another skill has is refused with `SkillFolderTaken` (by the repository).
 */
export class CreateSkill {
    constructor(
        private readonly deps: {
            skills: SkillRepository;
            workspaces: Workspaces;
            ids: IdGenerator;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        skill: CreateSkillInput;
    }): Promise<SkillView> {
        await assertEditor(this.deps.workspaces, input, () => new SkillNotFound());
        const { source, ...settings } = input.skill;
        const skill = Skill.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            source,
            clock: this.deps.clock,
        });
        await this.deps.skills.add(skill);
        const view = viewOf(skill);
        await recordVersion(this.deps, 'skill', input, view);
        return view;
    }
}
