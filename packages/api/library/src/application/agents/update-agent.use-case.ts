import type { Clock } from '@landed/kernel';
import type { Agent as AgentView, UpdateAgentInput } from '@landed/contracts';
import { AgentNotFound, ConcurrencyError } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { McpServerRepository } from '../../domain/ports/mcp-server.repository';
import type { WorkerMcpStore } from '../../domain/ports/worker-mcp.store';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertMayAllowAllCommands } from '../access/library-access';
import { nameOf } from './create-agent.use-case';
import { recordVersion } from '../versions/record-version';
import { agentOf, assertAgentFits } from './agent-lookup';
import { viewOf } from './agent-view';

/**
 * An Owner or an Admin saves an agent's settings as its next version. The save names the
 * version that was edited: when the agent moved on since, it is refused with
 * `ConcurrencyError`, so no one overwrites a change they have not seen. A skill or a tool block
 * the workspace does not have is refused with `UnknownSkill` or `UnknownBlock`. Turning "All commands" on is refused with
 * `NotAllowedToAllowAllCommands` unless the caller is an Owner or an Admin, and records who.
 */
export class UpdateAgent {
    constructor(
        private readonly deps: {
            agents: AgentRepository;
            skills: SkillRepository;
            blocks: BlockRepository;
            instructions?: InstructionRepository;
            mcpServers?: McpServerRepository;
            workerMcp?: WorkerMcpStore;
            workspaces: Workspaces;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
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
        const turnsOn = agent.turnsOnAllCommands(settings);
        if (turnsOn) await assertMayAllowAllCommands(this.deps.workspaces, input);
        await assertAgentFits(
            this.deps,
            input.workspaceId,
            settings,
            agent.settings.mcpServers.map(({ serverId }) => serverId),
        );
        agent.update(
            settings,
            this.deps.clock,
            turnsOn ? await nameOf(this.deps, input.userId) : null,
        );
        await this.deps.agents.save(agent, version);
        const view = viewOf(agent);
        await recordVersion(this.deps, 'agent', input, view);
        return view;
    }
}
