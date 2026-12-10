import { repositoryUsesOf, type RepositoryUse } from '@landed/contracts';
import type { GetPipeline } from '@landed/pipeline';
import type { RepositoryUses } from '@landed/project';

/**
 * Project's `RepositoryUses` port on pipeline's public `GetPipeline`. The pipeline module
 * imports the project module, so the query is looked up when it is first needed instead of
 * injected, which would make the two modules import each other.
 */
export class PipelineRepositoryUses implements RepositoryUses {
    constructor(private readonly getPipeline: () => GetPipeline) {}

    async of(
        userId: string,
        workspaceId: string,
        projectId: string,
    ): Promise<readonly RepositoryUse[]> {
        const pipeline = await this.getPipeline().execute({ userId, workspaceId, projectId });
        return pipeline.graph === null ? [] : repositoryUsesOf(pipeline.graph);
    }
}
