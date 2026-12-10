import { AgentNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { agentOf } from './agent-lookup';

/** An Owner or an Admin removes an agent from the workspace. */
export class DeleteAgent {
    constructor(private readonly deps: { agents: AgentRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string; agentId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, () => new AgentNotFound());
        await this.deps.agents.delete(await agentOf(this.deps.agents, input));
    }
}
