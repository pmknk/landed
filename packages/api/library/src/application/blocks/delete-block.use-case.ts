import type { Clock } from '@landed/kernel';
import { BlockNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { blockOf } from './block-lookup';

/**
 * An Owner or an Admin removes a block from the workspace. Every agent that called it as a
 * tool stops listing it, each as its next version.
 */
export class DeleteBlock {
    constructor(
        private readonly deps: {
            blocks: BlockRepository;
            agents: AgentRepository;
            workspaces: Workspaces;
            clock: Clock;
        },
    ) {}

    async execute(input: { userId: string; workspaceId: string; blockId: string }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, () => new BlockNotFound());
        const block = await blockOf(this.deps.blocks, input);
        const agents = await this.deps.agents.listByWorkspace(input.workspaceId);
        for (const agent of agents.filter((one) => one.usesTool(block.id))) {
            const version = agent.version;
            agent.dropTool(block.id, this.deps.clock);
            await this.deps.agents.save(agent, version);
        }
        await this.deps.blocks.delete(block);
    }
}
