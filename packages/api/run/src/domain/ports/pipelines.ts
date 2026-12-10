import type { PipelineGraph } from '@landed/contracts';

/** A project's saved pipeline, as the pipeline context answers for it. */
export interface SavedPipeline {
    /** Null while nothing is saved. */
    readonly graph: PipelineGraph | null;
    readonly version: number;
}

/** What the run context reads of pipelines, which belong to the pipeline context. */
export interface Pipelines {
    /** The project's saved pipeline, as its member `userId` sees it. */
    get(userId: string, workspaceId: string, projectId: string): Promise<SavedPipeline>;
}
