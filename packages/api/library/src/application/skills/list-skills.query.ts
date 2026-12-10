import type { SkillList } from '@landed/contracts';
import { SkillNotFound } from '../../domain/library.errors';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { viewOf } from './skill-view';

/** A workspace's skills, by name, for any of its members. */
export class ListSkills {
    constructor(private readonly deps: { skills: SkillRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<SkillList> {
        await assertMember(this.deps.workspaces, input, () => new SkillNotFound());
        const skills = await this.deps.skills.listByWorkspace(input.workspaceId);
        return { skills: skills.map(viewOf) };
    }
}
