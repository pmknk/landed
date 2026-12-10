import { BlockId } from '@landed/contracts';
import type { Block } from '../../domain/block/block.aggregate';
import { BlockNotFound } from '../../domain/library.errors';
import type { BlockRepository } from '../../domain/ports/block.repository';

/** The workspace's block with this id; throws `BlockNotFound` when it has none. */
export async function blockOf(
    blocks: BlockRepository,
    input: { workspaceId: string; blockId: string },
): Promise<Block> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!BlockId.safeParse(input.blockId).success) throw new BlockNotFound();
    const block = await blocks.get(input.workspaceId, input.blockId);
    if (block === null) throw new BlockNotFound();
    return block;
}

/** Throws `unknown()` unless the workspace has every listed block. */
export async function assertBlocksExist(
    blocks: BlockRepository,
    workspaceId: string,
    blockIds: readonly string[],
    unknown: () => Error,
): Promise<void> {
    if (blockIds.length === 0) return;
    const known = new Set((await blocks.listByWorkspace(workspaceId)).map(({ id }) => id));
    if (blockIds.some((id) => !known.has(id))) throw unknown();
}
