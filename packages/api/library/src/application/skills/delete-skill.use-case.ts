import type { Clock } from '@landed/kernel';
import { SkillNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { skillOf } from './skill-lookup';

/**
 * An Owner or an Admin removes a skill from the workspace. Every agent that listed it stops
 * listing it, each as its next version.
 */
export class DeleteSkill {
    constructor(
        private readonly deps: {
            skills: SkillRepository;
            agents: AgentRepository;
            workspaces: Workspaces;
            clock: Clock;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string; skillId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, () => new SkillNotFound());
        const skill = await skillOf(this.deps.skills, input);
        const agents = await this.deps.agents.listByWorkspace(input.workspaceId);
        const ref = { kind: 'landed', skillId: skill.id } as const;
        for (const agent of agents.filter((one) => one.usesSkill(ref))) {
            const version = agent.version;
            agent.dropSkill(ref, this.deps.clock);
            await this.deps.agents.save(agent, version);
        }
        await this.deps.skills.delete(skill);
    }
}
