import type { Clock } from '@landed/kernel';
import type { Agent as AgentView, UpdateAgentInput } from '@landed/contracts';
import {
    AgentNotFound,
    ConcurrencyError,
    UnknownBlock,
    UnknownSkill,
} from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { assertBlocksExist } from '../blocks/block-lookup';
import { agentOf, assertSkillsExist } from './agent-lookup';
import { viewOf } from './agent-view';

/**
 * An Owner or an Admin saves an agent's settings as its next version. The save names the
 * version that was edited: when the agent moved on since, it is refused with
 * `ConcurrencyError`, so no one overwrites a change they have not seen. A skill or a tool block
 * the workspace does not have is refused with `UnknownSkill` or `UnknownBlock`.
 */
export class UpdateAgent {
    constructor(
        private readonly deps: {
            agents: AgentRepository;
            skills: SkillRepository;
            blocks: BlockRepository;
            workspaces: Workspaces;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        agentId: string;
        agent: UpdateAgentInput;
    }): Promise<AgentView> {
        await assertEditor(this.deps.workspaces, input, () => new AgentNotFound());
        const agent = await agentOf(this.deps.agents, input);
        const { version, ...settings } = input.agent;
        if (agent.version !== version) throw new ConcurrencyError();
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
        agent.update(settings, this.deps.clock);
        await this.deps.agents.save(agent, version);
        return viewOf(agent);
    }
}
