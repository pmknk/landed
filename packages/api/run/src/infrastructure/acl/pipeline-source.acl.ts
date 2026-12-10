import type { GetPipeline } from '@landed/pipeline';
import type { Pipelines, SavedPipeline } from '../../domain/ports/pipelines';

/** Run's `Pipelines` port on pipeline's public `GetPipeline`. */
export class PipelineSourceAcl implements Pipelines {
    constructor(private readonly getPipeline: GetPipeline) {}

    async get(userId: string, workspaceId: string, projectId: string): Promise<SavedPipeline> {
        const { graph, version } = await this.getPipeline.execute({
            userId,
            workspaceId,
            projectId,
        });
        return { graph, version };
    }
}
