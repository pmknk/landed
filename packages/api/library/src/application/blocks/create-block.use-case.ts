import type { Clock, IdGenerator } from '@landed/kernel';
import type { Block as BlockView, CreateBlockInput } from '@landed/contracts';
import { Block } from '../../domain/block/block.aggregate';
import { BlockNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { viewOf } from './block-view';
import { assertSubPipelineFits } from './sub-pipeline-check';

/**
 * An Owner or an Admin adds a block to the workspace: HTTP, script, MCP or sub-pipeline. A
 * sub-pipeline whose map breaks the rules is refused with `InvalidSubPipeline`.
 */
export class CreateBlock {
    constructor(
        private readonly deps: {
            blocks: BlockRepository;
            agents: AgentRepository;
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
        block: CreateBlockInput;
    }): Promise<BlockView> {
        await assertEditor(this.deps.workspaces, input, () => new BlockNotFound());
        await assertSubPipelineFits(this.deps, input.workspaceId, input.block, null);
        const block = Block.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.block,
            clock: this.deps.clock,
        });
        await this.deps.blocks.add(block);
        const view = viewOf(block);
        await recordVersion(this.deps, 'block', input, view);
        return view;
    }
}
