import {
    subPipelineProblems,
    type BlockSettings,
    type CatalogBlock,
    type PipelineCatalog,
} from '@landed/contracts';
import { InvalidSubPipeline } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';

/**
 * Throws `InvalidSubPipeline` when a sub-pipeline's map breaks the rules against the
 * workspace's library (`subPipelineProblems`); any other kind of block passes as it is.
 */
export async function assertSubPipelineFits(
    deps: { agents: AgentRepository; blocks: BlockRepository },
    workspaceId: string,
    settings: BlockSettings,
    selfId: string | null,
): Promise<void> {
    if (settings.kind !== 'subpipeline') return;
    const agents = await deps.agents.listByWorkspace(workspaceId);
    const blocks = await deps.blocks.listByWorkspace(workspaceId);
    const catalog: PipelineCatalog = {
        agentIds: new Set(agents.map(({ id }) => id)),
        agents: new Map(agents.map((agent) => [agent.id, agent.settings])),
        blocks: new Map(blocks.map((block): [string, CatalogBlock] => [block.id, block.settings])),
    };
    const problems = subPipelineProblems(settings, catalog, selfId);
    if (problems.length > 0) throw new InvalidSubPipeline(problems);
}
