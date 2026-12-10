import type { CatalogAgent, CatalogBlock, PipelineCatalog } from '../pipeline/pipeline-rules';
import type { TicketLibrary } from './ticket.schema';

/** The pipeline catalog of a ticket's library copy: what the rules and the engine read. */
export function catalogOfLibrary(library: TicketLibrary): PipelineCatalog {
    return {
        agentIds: new Set(library.agents.map(({ id }) => id)),
        agents: new Map(library.agents.map((agent): [string, CatalogAgent] => [agent.id, agent])),
        blocks: new Map(
            library.blocks.map((block): [string, CatalogBlock] => [
                block.id,
                {
                    name: block.name,
                    kind: block.kind,
                    usableAsTool: block.usableAsTool,
                    inputs: block.inputs.map(({ name }) => ({ name })),
                    outputs: block.outputs.map(({ key, label, fields }) => ({
                        key,
                        label,
                        fields: fields.map(({ name, source }) => ({ name, source })),
                    })),
                    ...(block.kind === 'subpipeline' ? { graph: block.graph } : {}),
                },
            ]),
        ),
    };
}
