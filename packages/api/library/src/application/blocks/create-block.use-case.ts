import type { Clock, IdGenerator } from '@landed/kernel';
import type { Block as BlockView, CreateBlockInput } from '@landed/contracts';
import { Block } from '../../domain/block/block.aggregate';
import { BlockNotFound } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { viewOf } from './block-view';

/** An Owner or an Admin adds an HTTP or a script block to the workspace. */
export class CreateBlock {
    constructor(
        private readonly deps: {
            blocks: BlockRepository;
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
