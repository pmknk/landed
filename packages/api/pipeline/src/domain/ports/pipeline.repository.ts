import type { Pipeline } from '../pipeline/pipeline.aggregate';

/** Stores the projects' pipelines, one per project. */
export interface PipelineRepository {
    /**
     * Writes the pipeline if the stored one is still at `expectedVersion` (0: none is stored);
     * throws `ConcurrencyError` when it is not.
     */
    save(pipeline: Pipeline, expectedVersion: number): Promise<void>;

    /** The project's pipeline; null while none was saved. */
    get(workspaceId: string, projectId: string): Promise<Pipeline | null>;

    /** The workspace's saved pipelines. */
    listByWorkspace(workspaceId: string): Promise<Pipeline[]>;
}
