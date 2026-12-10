import type { Block as BlockView } from '@landed/contracts';
import type { Block } from '../../domain/block/block.aggregate';

/** The block as the web app reads it. */
export function viewOf(block: Block): BlockView {
    return {
        ...block.settings,
        id: block.id,
        version: block.version,
        createdAt: block.createdAt.toISOString(),
        updatedAt: block.updatedAt.toISOString(),
    };
}
