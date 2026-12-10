import type {
    Agent,
    Block,
    NodeOutput,
    PipelineCatalog,
    PipelineGraph,
    PipelineNode,
} from '@landed/contracts';
import { createContext, useContext } from 'react';

/** What every block and wire on the canvas reads: the map, the library and the problems. */
export interface MapContextValue {
    readonly graph: PipelineGraph;
    readonly catalog: PipelineCatalog;
    readonly agents: ReadonlyMap<string, Agent>;
    readonly blocks: ReadonlyMap<string, Block>;
    /** The ids of the wires that go back. */
    readonly loops: ReadonlySet<string>;
    /** The problems of each block, as sentences. */
    readonly problems: ReadonlyMap<string, readonly string[]>;
    /** A block's outputs, with the map's own labels for built-in ones. */
    readonly outputsOf: (node: PipelineNode) => NodeOutput[];
    readonly readOnly: boolean;
    /** The agent block shown opened, in place, if any. */
    readonly openId?: string | null;
    /** Opens or closes an agent block; without it, blocks cannot be opened. */
    readonly onToggleOpen?: (nodeId: string) => void;
    /** "+ Add rule" on an opened agent block. */
    readonly onAddRule?: (nodeId: string) => void;
    /** On a sub-pipeline's map: its outputs' labels, by key, for its Output nodes. */
    readonly subOutputLabels?: ReadonlyMap<string, string>;
    /** A ticket's way through the map, on the ticket page. */
    readonly trail?: MapTrail;
}

/** Where a ticket has been on its map, for the read-only ticket map. */
export interface MapTrail {
    /** The blocks it ran, or is running. */
    readonly visited: ReadonlySet<string>;
    /** The block it is on now, if it is still running. */
    readonly current: string | null;
    /** Blocks whose last run failed. */
    readonly failed: ReadonlySet<string>;
    /** The wires it followed. */
    readonly taken: ReadonlySet<string>;
    /** How many times it went back along each loop wire. */
    readonly loopCounts: ReadonlyMap<string, number>;
    /** A click on a block: the ticket page scrolls to its runs. */
    readonly onNodeClick?: (nodeId: string) => void;
}

export const MapContext = createContext<MapContextValue | null>(null);

export function useMap(): MapContextValue {
    const value = useContext(MapContext);
    if (value === null) throw new Error('useMap() must be used inside the pipeline map.');
    return value;
}
