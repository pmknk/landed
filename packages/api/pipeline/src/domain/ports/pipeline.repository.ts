import type { PipelinePickRule } from '@landed/contracts';
import type { Pipeline } from '../pipeline/pipeline.aggregate';

/** Stores the projects' pipelines, several per project, one of them its default. */
export interface PipelineRepository {
    /**
     * Stores a new pipeline; throws `ConcurrencyError` when the project got a default meanwhile
     * and this one is meant to be it.
     */
    add(pipeline: Pipeline): Promise<void>;

    /**
     * Writes the pipeline's map, name, description and colour if the stored one is still at
     * `expectedVersion`; throws `ConcurrencyError` when it is not.
     */
    save(pipeline: Pipeline, expectedVersion: number): Promise<void>;

    /** Makes the pipeline the project's default, and its other ones not. */
    setDefault(pipeline: Pipeline): Promise<void>;

    /** Removes a pipeline. */
    delete(pipeline: Pipeline): Promise<void>;

    /** The project's pipeline with this id; null when it has none. */
    get(workspaceId: string, projectId: string, pipelineId: string): Promise<Pipeline | null>;

    /** The project's pipelines, the default first, then by name. */
    listByProject(workspaceId: string, projectId: string): Promise<Pipeline[]>;

    /** The workspace's pipelines. */
    listByWorkspace(workspaceId: string): Promise<Pipeline[]>;
}

/** A project's pick rules, as they are stored. */
export interface StoredPickRules {
    readonly rules: readonly PipelinePickRule[];
    /** 0 while none were saved. */
    readonly version: number;
}

/** Stores each project's pick rules ("Which pipeline a new ticket gets"). */
export interface PickRuleRepository {
    get(workspaceId: string, projectId: string): Promise<StoredPickRules>;

    /**
     * Writes the rules as `expected + 1` if the stored ones are still at `expected`; throws
     * `ConcurrencyError` when they are not.
     */
    save(
        workspaceId: string,
        projectId: string,
        rules: readonly PipelinePickRule[],
        expected: number,
        now: Date,
    ): Promise<void>;
}

/** What the pipeline context asks the run context about a project's tickets. */
export interface PipelineTickets {
    /** Whether a ticket of the project is running (or waiting, or stuck) on the pipeline. */
    isRunning(workspaceId: string, projectId: string, pipelineId: string): Promise<boolean>;
}
