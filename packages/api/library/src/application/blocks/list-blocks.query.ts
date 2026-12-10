import type { BlockList } from '@landed/contracts';
import { BlockNotFound } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { viewOf } from './block-view';

/** A workspace's blocks, by name, for any of its members. */
export class ListBlocks {
    constructor(private readonly deps: { blocks: BlockRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<BlockList> {
        await assertMember(this.deps.workspaces, input, () => new BlockNotFound());
        const blocks = await this.deps.blocks.listByWorkspace(input.workspaceId);
        return { blocks: blocks.map(viewOf) };
    }
}
