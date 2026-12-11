import type { Clock } from '@landed/kernel';
import type { PipelineColor, PipelineGraph } from '@landed/contracts';

/** What a person sets on a pipeline besides its map. */
export interface PipelineDetails {
    readonly name: string;
    readonly description: string;
    readonly color: PipelineColor;
}

/** Everything a pipeline holds, as it is stored. */
interface PipelineState extends PipelineDetails {
    readonly id: string;
    readonly projectId: string;
    readonly workspaceId: string;
    readonly isDefault: boolean;
    /** Null at version 0, while its map was never saved. */
    readonly graph: PipelineGraph | null;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * One of a project's pipelines: a named map of blocks and wires its tickets run through. Its
 * graph is checked by the contract's schema and its rules by the use case before it reaches
 * it. Every save of the map makes a new version; a new pipeline is at version 0 until then
 * unless it starts as a copy of another one's map.
 */
export class Pipeline {
    readonly id: string;
    readonly projectId: string;
    readonly workspaceId: string;
    private details: PipelineDetails;
    private _isDefault: boolean;
    private _graph: PipelineGraph | null;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: PipelineState) {
        this.id = state.id;
        this.projectId = state.projectId;
        this.workspaceId = state.workspaceId;
        this.details = { name: state.name, description: state.description, color: state.color };
        this._isDefault = state.isDefault;
        this._graph = state.graph;
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new pipeline: its map copied from another one (version 1), or none yet (version 0). */
    static create(props: {
        id: string;
        projectId: string;
        workspaceId: string;
        details: PipelineDetails;
        isDefault: boolean;
        graph: PipelineGraph | null;
        clock: Clock;
    }): Pipeline {
        const now = props.clock.now();
        return new Pipeline({
            ...props.details,
            id: props.id,
            projectId: props.projectId,
            workspaceId: props.workspaceId,
            isDefault: props.isDefault,
            graph: props.graph,
            version: props.graph === null ? 0 : 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A pipeline as it was stored; for repositories only, so no rule is checked. */
    static restore(state: PipelineState): Pipeline {
        return new Pipeline(state);
    }

    get name(): string {
        return this.details.name;
    }

    get description(): string {
        return this.details.description;
    }

    get color(): PipelineColor {
        return this.details.color;
    }

    get isDefault(): boolean {
        return this._isDefault;
    }

    get graph(): PipelineGraph | null {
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

    /** A new name, description and colour; the map and its version stay. */
    describe(details: PipelineDetails, clock: Clock): void {
        this.details = { ...details };
        this.updatedAtMs = clock.now().getTime();
    }

    /** Whether it is the project's default; the repository keeps one default per project. */
    markDefault(isDefault: boolean): void {
        this._isDefault = isDefault;
    }
}
