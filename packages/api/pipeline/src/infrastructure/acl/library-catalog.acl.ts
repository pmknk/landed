import type { CatalogBlock, PipelineCatalog } from '@landed/contracts';
import type { ListAgents, ListBlocks } from '@landed/library';
import type { Library } from '../../domain/ports/library';

/**
 * Pipeline's `Library` port on library's public `ListAgents` and `ListBlocks`: the
 * anti-corruption layer that copies only the agents' ids and what the pipeline rules read of a
 * block (its kind, inputs and outputs), never an agent's instructions or a block's request.
 */
export class LibraryCatalogAcl implements Library {
    constructor(
        private readonly listAgents: ListAgents,
        private readonly listBlocks: ListBlocks,
    ) {}

    async catalogOf(userId: string, workspaceId: string): Promise<PipelineCatalog> {
        const [{ agents }, { blocks }] = await Promise.all([
            this.listAgents.execute({ userId, workspaceId }),
            this.listBlocks.execute({ userId, workspaceId }),
        ]);
        return {
            agentIds: new Set(agents.map(({ id }) => id)),
            blocks: new Map(
                blocks.map((block): [string, CatalogBlock] => [
                    block.id,
                    {
                        name: block.name,
                        kind: block.kind,
                        usableAsTool: block.usableAsTool,
                        inputs: block.inputs.map(({ name }) => ({ name })),
                        outputs: block.outputs.map(({ key, label, fields }) => ({
                            key,
                            label,
                            fields: fields.map(({ name }) => ({ name })),
                        })),
                    },
                ]),
            ),
        };
    }
}
