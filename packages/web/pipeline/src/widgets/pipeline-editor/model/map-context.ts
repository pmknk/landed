import type {
    Agent,
    ChangeMark,
    Block,
    NodeOutput,
    PipelineCatalog,
    RunEvent,
    PipelineGraph,
    PipelineNode,
    PipelinePosition,
    StartTrigger,
} from '@landed/contracts';
import { createContext, useContext } from 'react';
import type { FileAgentSkillsOf } from './useFileAgentSkills';

/** A flow as an opened flow block draws it: its map and its outputs' labels. */
export interface MapFlow {
    readonly id: string;
    readonly name: string;
    readonly graph: PipelineGraph;
    /** Its outputs' labels, by key, for its Output nodes. */
    readonly outputLabels: ReadonlyMap<string, string>;
}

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
    /** The agent or flow block shown opened, in place, if any. */
    readonly openId?: string | null;
    /** Opens or closes an agent or a flow block; without it, blocks cannot be opened. */
    readonly onToggleOpen?: (nodeId: string) => void;
    /** A flow by its block id, as an opened flow block draws it. */
    readonly flowOf?: (blockId: string) => MapFlow | undefined;
    /** "+ Add rule" on an opened agent block. */
    readonly onAddRule?: (nodeId: string) => void;
    /** On a sub-pipeline's map: its outputs' labels, by key, for its Output nodes. */
    readonly subOutputLabels?: ReadonlyMap<string, string>;
    /** A trigger picked on the entry point ("When"); without it, the trigger is only shown. */
    readonly onStartTrigger?: (trigger: StartTrigger) => void;
    /** A wire's middle dragged (an offset from its usual place), or reset with null. */
    readonly onBendWire?: (edgeId: string, bend: PipelinePosition | null) => void;
    /** A ticket's way through the map, on the ticket page. */
    readonly trail?: MapTrail;
    /**
     * The skills a machine or repository agent block uses, from its file's `skills:` (shown
     * until a run of the block reports the skills it was given).
     */
    readonly fileAgentSkills?: FileAgentSkillsOf;
    /** Blocks and wires an Ask AI change added or changed, not saved yet, by id. */
    readonly changeMarks?: {
        readonly nodes: Readonly<Record<string, ChangeMark>>;
        readonly edges: Readonly<Record<string, ChangeMark>>;
    };
}

/** Where a ticket has been on its map, for the read-only ticket map. */
export interface MapTrail {
    /** The blocks it ran, or is running. */
    readonly visited: ReadonlySet<string>;
    /** The block it is on now, if it is still running; inside a flow, `<flow>/<block>`. */
    readonly current: string | null;
    /** Blocks whose last run failed. */
    readonly failed: ReadonlySet<string>;
    /** The wires it followed. */
    readonly taken: ReadonlySet<string>;
    /** The output each block's last run finished with, by its (namespaced) id. */
    readonly outputs?: ReadonlyMap<string, string>;
    /** How many times it went back along each loop wire. */
    readonly loopCounts: ReadonlyMap<string, number>;
    /** The skills each agent block's last run had, by block id. */
    readonly skills?: ReadonlyMap<string, Extract<RunEvent, { type: 'skills' }>>;
    /** A click on a block: the ticket page scrolls to its runs. */
    readonly onNodeClick?: (nodeId: string) => void;
    /** A Wait on sub-tickets that ran: the sub-tickets it waits for, by the block's id. */
    readonly subTickets?: ReadonlyMap<string, readonly TrailSubTicket[]>;
}

/** A sub-ticket as the ticket map shows it under its Wait block. */
export interface TrailSubTicket {
    readonly key: string;
    readonly title: string;
    readonly status: string;
}

export const MapContext = createContext<MapContextValue | null>(null);

export function useMap(): MapContextValue {
    const value = useContext(MapContext);
    if (value === null) throw new Error('useMap() must be used inside the pipeline map.');
    return value;
}

/** The workspace's flows, by block id, as opened flow blocks draw them. */
export function mapFlowsOf(blocks: Iterable<Block>): ReadonlyMap<string, MapFlow> {
    const flows = new Map<string, MapFlow>();
    for (const block of blocks) {
        if (block.kind !== 'subpipeline') continue;
        flows.set(block.id, {
            id: block.id,
            name: block.name,
            graph: block.graph,
            outputLabels: new Map(block.outputs.map(({ key, label }) => [key, label])),
        });
    }
    return flows;
}
