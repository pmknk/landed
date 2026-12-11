import type { Pipeline as PipelineView } from '@landed/contracts';
import type { Pipeline } from '../../domain/pipeline/pipeline.aggregate';

/** The pipeline as the web app reads it; one whose map was never saved reads as version 0. */
export function viewOf(pipeline: Pipeline): PipelineView {
    return {
        id: pipeline.id,
        projectId: pipeline.projectId,
        name: pipeline.name,
        description: pipeline.description,
        color: pipeline.color,
        isDefault: pipeline.isDefault,
        graph: pipeline.graph,
        version: pipeline.version,
        createdAt: pipeline.createdAt.toISOString(),
        updatedAt: pipeline.version === 0 ? null : pipeline.updatedAt.toISOString(),
    };
}
