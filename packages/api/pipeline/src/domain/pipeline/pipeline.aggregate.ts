import type { Clock } from '@landed/kernel';
import type { PipelineGraph } from '@landed/contracts';

/** Everything a pipeline holds, as it is stored. */
interface PipelineState {
    readonly projectId: string;
    readonly workspaceId: string;
    readonly graph: PipelineGraph;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * A project's pipeline: the map of blocks and wires its tickets run through. Its graph is
 * checked by the contract's schema and its rules by the use case before it reaches it. Every
 * save makes a new version; a project has none until its first save.
 */
export class Pipeline {
    readonly projectId: string;
    readonly workspaceId: string;
    private _graph: PipelineGraph;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: PipelineState) {
        this.projectId = state.projectId;
        this.workspaceId = state.workspaceId;
        this._graph = state.graph;
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A project's first saved pipeline, at version 1. */
    static create(props: {
        projectId: string;
        workspaceId: string;
        graph: PipelineGraph;
        clock: Clock;
    }): Pipeline {
        const now = props.clock.now();
        return new Pipeline({ ...props, version: 1, createdAt: now, updatedAt: now });
    }

    /** A pipeline as it was stored; for repositories only, so no rule is checked. */
    static restore(state: PipelineState): Pipeline {
        return new Pipeline(state);
    }

    get graph(): PipelineGraph {
        return this._graph;
    }

    get version(): number {
        return this._version;
    }

    get createdAt(): Date {
        return new Date(this.createdAtMs);
    }

    get updatedAt(): Date {
        return new Date(this.updatedAtMs);
    }

    /** A new map, as the next version. */
    update(graph: PipelineGraph, clock: Clock): void {
        this._graph = graph;
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
