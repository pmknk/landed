import type { Block } from '../block/block.aggregate';

/** Stores a workspace's blocks. */
export interface BlockRepository {
    /** Stores a new block. */
    add(block: Block): Promise<void>;

    /**
     * Writes the block's settings if the stored one is still at `expectedVersion`; throws
     * `ConcurrencyError` when it is not (or it was deleted meanwhile).
     */
    save(block: Block, expectedVersion: number): Promise<void>;

    /** Removes the block. Removing a removed block does nothing. */
    delete(block: Block): Promise<void>;

    /** The workspace's block with this id; null when the workspace has none. */
    get(workspaceId: string, blockId: string): Promise<Block | null>;

    /** The workspace's blocks, by name (then by id). */
    listByWorkspace(workspaceId: string): Promise<Block[]>;
}
