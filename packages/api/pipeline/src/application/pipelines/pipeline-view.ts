import type { Pipeline as PipelineView } from '@landed/contracts';
import type { Pipeline } from '../../domain/pipeline/pipeline.aggregate';

/** The pipeline as the web app reads it; a project with none saved reads as version 0. */
export function viewOf(projectId: string, pipeline: Pipeline | null): PipelineView {
    if (pipeline === null) return { projectId, graph: null, version: 0, updatedAt: null };
    return {
        projectId,
        graph: pipeline.graph,
        version: pipeline.version,
        updatedAt: pipeline.updatedAt.toISOString(),
    };
}
