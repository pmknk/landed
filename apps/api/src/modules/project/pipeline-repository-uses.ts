import { repositoryUsesOf } from '@landed/contracts';
import type { ListBlocks } from '@landed/library';
import type { ListPipelineRepositoryUses } from '@landed/pipeline';
import type { NodeRepositoryUse, RepositoryUses } from '@landed/project';

/**
 * Project's `RepositoryUses` port on pipeline's public `ListPipelineRepositoryUses` and the
 * library's `ListBlocks` (its flows' maps). The pipeline module imports the project module, so
 * the queries are looked up when they are first needed instead of injected, which would make
 * the modules import each other.
 */
export class PipelineRepositoryUses implements RepositoryUses {
    constructor(
        private readonly pipelineUses: () => ListPipelineRepositoryUses,
        private readonly listBlocks: () => ListBlocks,
    ) {}

    async of(userId: string, workspaceId: string): Promise<readonly NodeRepositoryUse[]> {
        const [pipelines, { blocks }] = await Promise.all([
            this.pipelineUses().execute({ userId, workspaceId }),
            this.listBlocks().execute({ userId, workspaceId }),
        ]);
        const flows = blocks.flatMap((block) =>
            block.kind === 'subpipeline'
                ? repositoryUsesOf(block.graph).map(
                      (use): NodeRepositoryUse => ({
                          kind: 'flow',
                          ownerId: block.id,
                          ownerName: block.name,
                          ...use,
                      }),
                  )
                : [],
        );
        return [
            ...pipelines.map(
                (use): NodeRepositoryUse => ({
                    kind: 'pipeline',
                    ownerId: use.projectId,
                    ownerName: '',
                    repositoryKey: use.repositoryKey,
                    nodeId: use.nodeId,
                    nodeTitle: use.nodeTitle,
                }),
            ),
            ...flows,
        ];
    }
}
