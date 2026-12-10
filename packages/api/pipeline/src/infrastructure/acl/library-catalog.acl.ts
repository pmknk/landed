import type { CatalogAgent, CatalogBlock, PipelineCatalog } from '@landed/contracts';
import type { ListAgents, ListBlocks } from '@landed/library';
import type { Library } from '../../domain/ports/library';

/**
 * Pipeline's `Library` port on library's public `ListAgents` and `ListBlocks`: the
 * anti-corruption layer that copies only what the pipeline rules read of an agent (its id,
 * tools, milestones, rules and checks) and of a block (its kind, inputs, outputs and a flow's
 * map), never an agent's instructions or a block's request.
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
            agents: new Map(
                agents.map((agent): [string, CatalogAgent] => [
                    agent.id,
                    {
                        tools: agent.tools,
                        milestones: agent.milestones,
                        rules: agent.rules,
                        checks: agent.checks,
                    },
                ]),
            ),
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
                        // A flow's map: how deep the flows on a map nest.
                        ...(block.kind === 'subpipeline' ? { graph: block.graph } : {}),
                    },
                ]),
            ),
        };
    }
}
