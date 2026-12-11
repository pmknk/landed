import type { PipelineList } from '@landed/contracts';
import { PipelineNotFound, type GetPipeline, type ListPipelines } from '@landed/pipeline';
import type { Pipelines, SavedPipeline } from '../../domain/ports/pipelines';

/** Run's `Pipelines` port on pipeline's public `GetPipeline` and `ListPipelines`. */
export class PipelineSourceAcl implements Pipelines {
    constructor(
        private readonly getPipeline: GetPipeline,
        private readonly listPipelines: ListPipelines,
    ) {}

    async get(
        userId: string,
        workspaceId: string,
        projectId: string,
        pipelineId: string | null,
    ): Promise<SavedPipeline | null> {
        try {
            const { id, name, graph, version } = await this.getPipeline.execute({
                userId,
                workspaceId,
                projectId,
                pipelineId,
            });
            return { id, name, graph, version };
        } catch (error) {
            if (error instanceof PipelineNotFound) return null;
            throw error;
        }
    }

    list(userId: string, workspaceId: string, projectId: string): Promise<PipelineList> {
        return this.listPipelines.execute({ userId, workspaceId, projectId });
    }
}
