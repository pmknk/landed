import type { Clock, IdGenerator } from '@landed/kernel';
import type { Agent as AgentView, CreateAgentInput } from '@landed/contracts';
import { Agent } from '../../domain/agent/agent.aggregate';
import { AgentNotFound, UnknownBlock, UnknownSkill } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { assertBlocksExist } from '../blocks/block-lookup';
import { assertSkillsExist } from './agent-lookup';
import { viewOf } from './agent-view';

/**
 * An Owner or an Admin adds an agent to the workspace, blank or copied from a Landed agent. A
 * skill or a tool block the workspace does not have is refused with `UnknownSkill` or
 * `UnknownBlock`.
 */
export class CreateAgent {
    constructor(
        private readonly deps: {
            agents: AgentRepository;
            skills: SkillRepository;
            blocks: BlockRepository;
            workspaces: Workspaces;
            ids: IdGenerator;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        agent: CreateAgentInput;
    }): Promise<AgentView> {
        await assertEditor(this.deps.workspaces, input, () => new AgentNotFound());
        const { template, ...settings } = input.agent;
        await assertSkillsExist(
            this.deps.skills,
            input.workspaceId,
            settings.skillIds,
            () => new UnknownSkill(),
        );
        await assertBlocksExist(
            this.deps.blocks,
            input.workspaceId,
            settings.tools,
            () => new UnknownBlock(),
        );
        const agent = Agent.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            template,
            clock: this.deps.clock,
        });
        await this.deps.agents.add(agent);
        return viewOf(agent);
    }
}
