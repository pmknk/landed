import type { Clock, IdGenerator } from '@landed/kernel';
import type { Agent as AgentView, CreateAgentInput } from '@landed/contracts';
import { Agent } from '../../domain/agent/agent.aggregate';
import { AgentNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { assertAgentFits } from './agent-lookup';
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
            instructions?: InstructionRepository;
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
        agent: CreateAgentInput;
    }): Promise<AgentView> {
        await assertEditor(this.deps.workspaces, input, () => new AgentNotFound());
        const { template, ...settings } = input.agent;
        await assertAgentFits(this.deps, input.workspaceId, settings);
        const agent = Agent.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            template,
            clock: this.deps.clock,
        });
        await this.deps.agents.add(agent);
        const view = viewOf(agent);
        await recordVersion(this.deps, 'agent', input, view);
        return view;
    }
}
