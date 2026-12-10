import type { Block } from '@landed/contracts';
import { BlockNotFound } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { blockOf } from './block-lookup';
import { viewOf } from './block-view';

/** One block of a workspace, for any of its members. */
export class GetBlock {
    constructor(private readonly deps: { blocks: BlockRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string; blockId: string }): Promise<Block> {
        await assertMember(this.deps.workspaces, input, () => new BlockNotFound());
        return viewOf(await blockOf(this.deps.blocks, input));
    }
}
