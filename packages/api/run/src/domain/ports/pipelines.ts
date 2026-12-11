import type { PickTicket, PipelineGraph, PipelineList } from '@landed/contracts';

/** One of a project's pipelines, as the pipeline context answers for it. */
export interface SavedPipeline {
    readonly id: string;
    readonly name: string;
    /** Null while its map was never saved. */
    readonly graph: PipelineGraph | null;
    readonly version: number;
}

/** What the run context reads of pipelines, which belong to the pipeline context. */
export interface Pipelines {
    /**
     * The project's pipeline with this id (its default when null), as its member `userId` sees
     * it; null when the project has no such pipeline.
     */
    get(
        userId: string,
        workspaceId: string,
        projectId: string,
        pipelineId: string | null,
    ): Promise<SavedPipeline | null>;

    /** The project's pipelines and pick rules. */
    list(userId: string, workspaceId: string, projectId: string): Promise<PipelineList>;
}

export type { PickTicket };
