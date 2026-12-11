import type { Clock } from '@landed/kernel';
import type { Skill as SkillView, UpdateSkillInput } from '@landed/contracts';
import { ConcurrencyError, SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { skillOf } from './skill-lookup';
import { viewOf } from './skill-view';

/**
 * An Owner or an Admin saves a skill as its next version. The save names the version that was
 * edited: when the skill moved on since, it is refused with `ConcurrencyError`.
 */
export class UpdateSkill {
    constructor(
        private readonly deps: {
            skills: SkillRepository;
            workspaces: Workspaces;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        skillId: string;
        skill: UpdateSkillInput;
    }): Promise<SkillView> {
        await assertEditor(this.deps.workspaces, input, () => new SkillNotFound());
        const skill = await skillOf(this.deps.skills, input);
        const { version, source, ...settings } = input.skill;
        if (skill.version !== version) throw new ConcurrencyError();
        skill.update(settings, this.deps.clock, source);
        await this.deps.skills.save(skill, version);
        const view = viewOf(skill);
        await recordVersion(this.deps, 'skill', input, view);
        return view;
    }
}
