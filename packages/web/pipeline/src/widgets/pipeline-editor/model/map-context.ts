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
}

export const MapContext = createContext<MapContextValue | null>(null);

export function useMap(): MapContextValue {
    const value = useContext(MapContext);
    if (value === null) throw new Error('useMap() must be used inside the pipeline map.');
    return value;
}
