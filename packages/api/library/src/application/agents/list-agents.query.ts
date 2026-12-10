import type { AgentList } from '@landed/contracts';
import { AgentNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { viewOf } from './agent-view';

/** A workspace's agents, by name, for any of its members. */
export class ListAgents {
    constructor(private readonly deps: { agents: AgentRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<AgentList> {
        await assertMember(this.deps.workspaces, input, () => new AgentNotFound());
        const agents = await this.deps.agents.listByWorkspace(input.workspaceId);
        return { agents: agents.map(viewOf) };
    }
}
