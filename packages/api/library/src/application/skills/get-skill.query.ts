import type { Skill } from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { skillOf } from './skill-lookup';
import { viewOf } from './skill-view';

/** One skill of a workspace, for any of its members. */
export class GetSkill {
    constructor(private readonly deps: { skills: SkillRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string; skillId: string }): Promise<Skill> {
        await assertMember(this.deps.workspaces, input, () => new SkillNotFound());
        return viewOf(await skillOf(this.deps.skills, input));
    }
}
