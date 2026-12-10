import type { Agent } from '@landed/contracts';
import { AgentNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { agentOf } from './agent-lookup';
import { viewOf } from './agent-view';

/** One agent of a workspace, for any of its members. */
export class GetAgent {
    constructor(private readonly deps: { agents: AgentRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string; agentId: string }): Promise<Agent> {
        await assertMember(this.deps.workspaces, input, () => new AgentNotFound());
        return viewOf(await agentOf(this.deps.agents, input));
    }
}
