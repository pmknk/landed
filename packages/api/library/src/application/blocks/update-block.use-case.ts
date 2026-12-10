import type { Clock } from '@landed/kernel';
import type { Block as BlockView, BlockSettings, UpdateBlockInput } from '@landed/contracts';
import { BlockKindChanged, BlockNotFound, ConcurrencyError } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import { recordVersion } from '../versions/record-version';
import { blockOf } from './block-lookup';
import { viewOf } from './block-view';

/** The settings of a save, without the version it names. */
function settingsOf(input: UpdateBlockInput): BlockSettings {
    const common = {
        name: input.name,
        description: input.description,
        inputs: input.inputs,
        usableAsTool: input.usableAsTool,
    };
    return input.kind === 'http'
        ? { ...common, kind: input.kind, request: input.request, outputs: input.outputs }
        : { ...common, kind: input.kind, script: input.script, outputs: input.outputs };
}

/**
 * An Owner or an Admin saves a block as its next version. The save names the version that was
 * edited: when the block moved on since, it is refused with `ConcurrencyError`. A block keeps
 * its kind: a save of the other kind is refused with `BlockKindChanged`.
 */
export class UpdateBlock {
    constructor(
        private readonly deps: {
            blocks: BlockRepository;
            workspaces: Workspaces;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        blockId: string;
        block: UpdateBlockInput;
    }): Promise<BlockView> {
        await assertEditor(this.deps.workspaces, input, () => new BlockNotFound());
        const block = await blockOf(this.deps.blocks, input);
        const version = input.block.version;
        if (block.version !== version) throw new ConcurrencyError();
        if (block.kind !== input.block.kind) throw new BlockKindChanged();
        block.update(settingsOf(input.block), this.deps.clock);
        await this.deps.blocks.save(block, version);
        const view = viewOf(block);
        await recordVersion(this.deps, 'block', input, view);
        return view;
    }
}
