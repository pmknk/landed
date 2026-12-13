import type { Clock, IdGenerator } from '@landed/kernel';
import type { Agent as AgentView, CreateAgentInput } from '@landed/contracts';
import { Agent } from '../../domain/agent/agent.aggregate';
import { AgentNotFound } from '../../domain/library.errors';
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
import { recordVersion } from '../versions/record-version';
import { assertAgentFits } from './agent-lookup';
import { viewOf } from './agent-view';

/** A person's name as an agent records it; their id when it is not known. */
export async function nameOf(deps: { people?: People }, userId: string): Promise<string> {
    return (await deps.people?.nameOf(userId)) ?? userId;
}

/**
 * An Owner or an Admin adds an agent to the workspace, blank or copied from a Landed agent. A
 * skill or a tool block the workspace does not have is refused with `UnknownSkill` or
 * `UnknownBlock`. An agent that may run every command is refused with
 * `NotAllowedToAllowAllCommands` unless the caller is an Owner or an Admin, and records who.
 */
export class CreateAgent {
    constructor(
        private readonly deps: {
            agents: AgentRepository;
            skills: SkillRepository;
            blocks: BlockRepository;
            instructions?: InstructionRepository;
            mcpServers?: McpServerRepository;
            workerMcp?: WorkerMcpStore;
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
        if (settings.commandsMode === 'all') {
            await assertMayAllowAllCommands(this.deps.workspaces, input);
        }
        await assertAgentFits(this.deps, input.workspaceId, settings);
        const agent = Agent.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings,
            template,
            clock: this.deps.clock,
            by: await nameOf(this.deps, input.userId),
        });
        await this.deps.agents.add(agent);
        const view = viewOf(agent);
        await recordVersion(this.deps, 'agent', input, view);
        return view;
    }
}
