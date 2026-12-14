import {
    CONDITION_NO_KEY,
    CONDITION_OTHER_KEY,
    CONDITION_YES_KEY,
    FAILED_OUTPUT_KEY,
    FLOW_NEXT_KEY,
    DEFAULT_PIPELINE_LOOPS,
    DEFAULT_TEST_LOOPS,
    TESTS_FAILED_OUTPUT,
    newRunTestsNode,
    newWriteTestsNode,
    PERSON_ANSWERED_KEY,
    PERSON_CANCEL_KEY,
    PipelineNodeKind,
    loopEdgeIds,
    nodeTitle,
    waitOutputs,
    type AgentNode,
    type Block,
    type ConditionBranch,
    type ConditionNode,
    type DoneNode,
    type LibraryBlockNode,
    type OutputNode,
    type PersonNode,
    type PipelineEdge,
    type PipelineGraph,
    type PipelineNode,
    type PipelineOutput,
    type PipelinePosition,
    type ReturnMode,
    type WaitNode,
} from '@landed/contracts';
import type { Node, NodeChangeset } from '@xyflow/react';

// The pipeline editor's state and every change it makes, as pure functions. The map's graph is
// the truth; React Flow's own nodes (`flow`) are kept beside it only for what the canvas
// measures (each block's size), and follow the graph's blocks and positions.

/** React Flow's node for one block; what it draws is read from the graph by its id. */
export type MapFlowNode = Node<Record<string, never>, 'block'>;

/** The one node type the canvas draws. */
export const MAP_NODE_TYPE = 'block';

export interface EditorState {
    readonly graph: PipelineGraph;
    readonly flow: readonly MapFlowNode[];
    /** The block whose settings the inspector shows. */
    readonly selectedId: string | null;
    /** Whether the map changed since it was loaded or saved. */
    readonly dirty: boolean;
}

const flowNodeOf = (node: PipelineNode): MapFlowNode => ({
    id: node.id,
    type: MAP_NODE_TYPE,
    position: node.position,
    data: {},
    deletable: false,
});

/** The editor on a loaded (or default) map, nothing selected and nothing changed. */
export function initialEditor(graph: PipelineGraph, selectedId: string | null = null): EditorState {
    return { graph, flow: graph.nodes.map(flowNodeOf), selectedId, dirty: false };
}

/** React Flow's nodes, with `selected` on the inspected block. */
export function flowNodes(state: EditorState): MapFlowNode[] {
    return state.flow.map((node) =>
        Boolean(node.selected) === (node.id === state.selectedId)
            ? node
            : { ...node, selected: node.id === state.selectedId },
    );
}

/** The canvas's changes: sizes it measured, blocks dragged, a block clicked. */
export function applyFlowChanges(
    state: EditorState,
    changes: NodeChangeset<MapFlowNode>,
): EditorState {
    let { graph, selectedId, dirty } = state;
    for (const change of changes) {
        if (change.type === 'position' && change.position) {
            const position = roundPosition(change.position);
            graph = {
                ...graph,
                nodes: graph.nodes.map((node) =>
                    node.id === change.id ? { ...node, position } : node,
                ),
            };
            dirty = true;
        }
        if (change.type === 'select') {
            if (change.selected) selectedId = change.id;
            else if (selectedId === change.id) selectedId = null;
        }
    }
    return { graph, flow: changes.applyTo([...state.flow]), selectedId, dirty };
}

const roundPosition = ({ x, y }: PipelinePosition): PipelinePosition => ({
    x: Math.round(x),
    y: Math.round(y),
});

export function selectNode(state: EditorState, selectedId: string | null): EditorState {
    return { ...state, selectedId };
}

/** Adds a block and selects it. */
export function addNode(state: EditorState, node: PipelineNode): EditorState {
    return {
        graph: { ...state.graph, nodes: [...state.graph.nodes, node] },
        flow: [...state.flow, flowNodeOf(node)],
        selectedId: node.id,
        dirty: true,
    };
}

/** Replaces one block's settings (never its id, kind or position). */
export function updateNode(
    state: EditorState,
    id: string,
    update: (node: PipelineNode) => PipelineNode,
): EditorState {
    return {
        ...state,
        graph: {
            ...state.graph,
            nodes: state.graph.nodes.map((node) => (node.id === id ? update(node) : node)),
        },
        dirty: true,
    };
}

/** Removes a block and every wire to or from it. */
export function removeNode(state: EditorState, id: string): EditorState {
    return {
        graph: {
            nodes: state.graph.nodes.filter((node) => node.id !== id),
            edges: state.graph.edges.filter((edge) => edge.source !== id && edge.target !== id),
        },
        flow: state.flow.filter((node) => node.id !== id),
        selectedId: state.selectedId === id ? null : state.selectedId,
        dirty: true,
    };
}

/** A wire's id: one per output, since an output goes to one block. */
export function edgeIdOf(source: string, output: string): string {
    const id = `${source}--${output}`;
    if (id.length <= MAX_EDGE_ID_LENGTH) return id;
    // Too long for an id (a long output name): keep the start readable, end with a hash of it all.
    const hash = hashOf(id);
    return `${id.slice(0, MAX_EDGE_ID_LENGTH - hash.length - 1)}-${hash}`;
}

/** The state with every wire's id short enough to save (an older editor made longer ones). */
export function withEdgeIds(state: EditorState): EditorState {
    if (state.graph.edges.every(({ id }) => id.length <= MAX_EDGE_ID_LENGTH)) return state;
    const edges = state.graph.edges.map((edge) =>
        edge.id.length <= MAX_EDGE_ID_LENGTH
            ? edge
            : { ...edge, id: edgeIdOf(edge.source, edge.sourceOutput) },
    );
    return { ...state, graph: { ...state.graph, edges } };
}

/** The longest id a wire may have (`PipelineEdgeId`). */
const MAX_EDGE_ID_LENGTH = 40;

/** A short, stable hash of `text` (FNV-1a, base 36). */
function hashOf(text: string): string {
    let hash = 0x811c9dc5;
    for (let at = 0; at < text.length; at += 1) {
        hash ^= text.charCodeAt(at);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(36);
}

/**
 * Sends a block's output to `target`, or nowhere (the ticket stops there) for null. A wire
 * that now goes back gets the default "max"; every other loses its "max".
 */
export function wireOutput(
    state: EditorState,
    source: string,
    output: string,
    target: string | null,
): EditorState {
    const others = state.graph.edges.filter(
        (edge) => !(edge.source === source && edge.sourceOutput === output),
    );
    const added: PipelineEdge[] =
        target === null
            ? []
            : [
                  {
                      id: edgeIdOf(source, output),
                      source,
                      sourceOutput: output,
                      target,
                      maxLoops: null,
                      returnMode: 'fresh',
                  },
              ];
    const graph = { ...state.graph, edges: [...others, ...added] };
    return { ...state, graph: withLoopMaxes(graph), dirty: true };
}

/**
 * The "max" a new wire back gets: a Run tests block's "Failed" loops back up to
 * `DEFAULT_TEST_LOOPS` times (then a person decides), any other wire `DEFAULT_PIPELINE_LOOPS`.
 */
function defaultLoopsOf(graph: PipelineGraph, edge: PipelineEdge): number {
    const source = graph.nodes.find(({ id }) => id === edge.source);
    return source?.kind === PipelineNodeKind.enum.agent &&
        source.tests?.run != null &&
        edge.sourceOutput === TESTS_FAILED_OUTPUT
        ? DEFAULT_TEST_LOOPS
        : DEFAULT_PIPELINE_LOOPS;
}

/** Every wire that goes back keeps its "max" or gets the default; the others have none. */
function withLoopMaxes(graph: PipelineGraph): PipelineGraph {
    const loops = loopEdgeIds(graph);
    return {
        ...graph,
        edges: graph.edges.map((edge) => {
            const maxLoops = loops.has(edge.id)
                ? (edge.maxLoops ?? defaultLoopsOf(graph, edge))
                : null;
            return edge.maxLoops === maxLoops ? edge : { ...edge, maxLoops };
        }),
    };
}

/** The "max" of a wire that goes back; null while its field is empty. */
export function setLoopMax(
    state: EditorState,
    edgeId: string,
    maxLoops: number | null,
): EditorState {
    return {
        ...state,
        graph: {
            ...state.graph,
            edges: state.graph.edges.map((edge) =>
                edge.id === edgeId ? { ...edge, maxLoops } : edge,
            ),
        },
        dirty: true,
    };
}

/** Where a wire's middle was dragged to (an offset from its usual place); null resets it. */
export function setWireBend(
    state: EditorState,
    edgeId: string,
    bend: PipelinePosition | null,
): EditorState {
    return {
        ...state,
        graph: {
            ...state.graph,
            edges: state.graph.edges.map((edge) => {
                if (edge.id !== edgeId) return edge;
                if (bend !== null) return { ...edge, bend };
                const next = { ...edge };
                delete next.bend;
                return next;
            }),
        },
        dirty: true,
    };
}

/**
 * Moves an end of a wire: the output it starts from and the block it goes to. The wire keeps
 * its "max" and how it returns when it still goes back; its drawn bend starts over.
 */
export function reconnectWire(
    state: EditorState,
    edgeId: string,
    source: string,
    output: string,
    target: string,
): EditorState {
    const old = state.graph.edges.find(({ id }) => id === edgeId);
    if (old === undefined) return state;
    if (old.source === source && old.sourceOutput === output && old.target === target) return state;
    const cleared = wireOutput(state, old.source, old.sourceOutput, null);
    const wired = wireOutput(cleared, source, output, target);
    const id = edgeIdOf(source, output);
    return {
        ...wired,
        graph: {
            ...wired.graph,
            edges: wired.graph.edges.map((edge) =>
                edge.id === id
                    ? {
                          ...edge,
                          returnMode: old.returnMode,
                          maxLoops: edge.maxLoops === null ? null : (old.maxLoops ?? edge.maxLoops),
                      }
                    : edge,
            ),
        },
    };
}

/** How a wire that goes back to an agent block runs it again. */
export function setReturnMode(
    state: EditorState,
    edgeId: string,
    returnMode: ReturnMode,
): EditorState {
    return {
        ...state,
        graph: {
            ...state.graph,
            edges: state.graph.edges.map((edge) =>
                edge.id === edgeId ? { ...edge, returnMode } : edge,
            ),
        },
        dirty: true,
    };
}

/** An agent's or a person's outputs: their wires follow a key that changes with a label. */
export function setOutputs(
    state: EditorState,
    nodeId: string,
    outputs: readonly PipelineOutput[],
    renamed: ReadonlyMap<string, string> = new Map(),
): EditorState {
    const keys = new Set(outputs.map(({ key }) => key));
    const updated = updateNode(state, nodeId, (node) =>
        node.kind === PipelineNodeKind.enum.agent || node.kind === PipelineNodeKind.enum.person
            ? { ...node, outputs: [...outputs] }
            : node,
    );
    const edges = updated.graph.edges.flatMap((edge) => {
        if (edge.source !== nodeId) return [edge];
        const key = renamed.get(edge.sourceOutput) ?? edge.sourceOutput;
        if (!keys.has(key)) return [];
        return [{ ...edge, sourceOutput: key, id: edgeIdOf(nodeId, key) }];
    });
    return { ...updated, graph: withLoopMaxes({ ...updated.graph, edges }) };
}

/**
 * Puts `flow` in a flow block (or a "Pick a flow" placeholder): its inputs keep what they had,
 * and the wire from "Next" now leaves each of the flow's outputs, so the map goes on as before.
 * Wires from outputs the flow does not have are taken off.
 */
export function pickFlow(state: EditorState, nodeId: string, flow: Block): EditorState {
    const updated = updateNode(state, nodeId, (node) =>
        node.kind === PipelineNodeKind.enum.block
            ? {
                  ...node,
                  blockId: flow.id,
                  inputs: flow.inputs.map(({ name }) => ({
                      name,
                      value: node.inputs.find((input) => input.name === name)?.value ?? '',
                  })),
              }
            : node,
    );
    const keys = new Set([...flow.outputs.map(({ key }) => key), FAILED_OUTPUT_KEY]);
    const edges = updated.graph.edges.flatMap((edge): PipelineEdge[] => {
        if (edge.source !== nodeId) return [edge];
        if (edge.sourceOutput === FLOW_NEXT_KEY) {
            return flow.outputs.map(({ key }) => ({
                ...edge,
                id: edgeIdOf(nodeId, key),
                sourceOutput: key,
            }));
        }
        return keys.has(edge.sourceOutput) ? [edge] : [];
    });
    const unique = edges.filter(
        (edge, index) => edges.findIndex(({ id }) => id === edge.id) === index,
    );
    return { ...updated, graph: withLoopMaxes({ ...updated.graph, edges: unique }) };
}

/**
 * A condition's branches: with some, its outputs are theirs and Other; with none, No and Yes.
 * Wires from outputs it no longer has are taken off; `renamed` carries a renamed branch's wire.
 */
export function setBranches(
    state: EditorState,
    nodeId: string,
    branches: readonly ConditionBranch[],
    renamed: ReadonlyMap<string, string> = new Map(),
): EditorState {
    const keys = new Set(
        branches.length > 0
            ? [...branches.map(({ key }) => key), CONDITION_OTHER_KEY]
            : [CONDITION_NO_KEY, CONDITION_YES_KEY],
    );
    const updated = updateNode(state, nodeId, (node) =>
        node.kind === PipelineNodeKind.enum.condition ? { ...node, branches: [...branches] } : node,
    );
    const edges = updated.graph.edges.flatMap((edge) => {
        if (edge.source !== nodeId) return [edge];
        const key = renamed.get(edge.sourceOutput) ?? edge.sourceOutput;
        if (!keys.has(key)) return [];
        return [{ ...edge, sourceOutput: key, id: edgeIdOf(nodeId, key) }];
    });
    return { ...updated, graph: withLoopMaxes({ ...updated.graph, edges }) };
}

/**
 * Changes a Wait block: its mode, or its webhook outputs (`renamed` carries a renamed output's
 * wire). The wires of outputs it no longer has are removed.
 */
export function setWait(
    state: EditorState,
    nodeId: string,
    update: (node: WaitNode) => WaitNode,
    renamed: ReadonlyMap<string, string> = new Map(),
): EditorState {
    let keys = new Set<string>();
    const updated = updateNode(state, nodeId, (node) => {
        if (node.kind !== PipelineNodeKind.enum.wait) return node;
        const changed = update(node);
        keys = new Set(waitOutputs(changed).map(({ key }) => key));
        return changed;
    });
    const edges = updated.graph.edges.flatMap((edge) => {
        if (edge.source !== nodeId) return [edge];
        const key = renamed.get(edge.sourceOutput) ?? edge.sourceOutput;
        if (!keys.has(key)) return [];
        return [{ ...edge, sourceOutput: key, id: edgeIdOf(nodeId, key) }];
    });
    return { ...updated, graph: withLoopMaxes({ ...updated.graph, edges }) };
}

/** A key for a label: lower case, `_` between words, starting with a letter. */
export function keyOf(label: string): string {
    const slug = label
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36);
    return /^[a-z]/.test(slug) ? slug : `o_${slug}`.replace(/_+$/, '') || 'output';
}

/** `base`, or `base_2`, `base_3`… — the first one not in `taken`. */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
    if (!taken.has(base)) return base;
    for (let n = 2; ; n += 1) {
        const key = `${base}_${n}`;
        if (!taken.has(key)) return key;
    }
}

/** A field name as typed, kept to what a field name may hold. */
export const fieldNameOf = (typed: string): string =>
    typed
        .toLowerCase()
        .replace(/[\s-]+/g, '_')
        .replace(/[^a-z0-9_]/g, '');

/** `base`, or `base 2`, `base 3`… — the first title no block of the map has. */
export function uniqueTitle(graph: PipelineGraph, base: string): string {
    const taken = new Set(
        graph.nodes.map((node) => nodeTitle(node)?.trim().toLowerCase()).filter(Boolean),
    );
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; ; n += 1) {
        const title = `${base} ${n}`;
        if (!taken.has(title.toLowerCase())) return title;
    }
}

/** A new block's id on the map. */
export function newNodeId(kind: string): string {
    return `${kind}-${crypto.randomUUID().slice(0, 8)}`;
}

/** The kinds the Add toolbar adds. */
export interface NewNodeOptions {
    readonly position: PipelinePosition;
    readonly title: string;
}

export function newAgentNode({ position, title }: NewNodeOptions): AgentNode {
    return {
        id: newNodeId('agent'),
        kind: PipelineNodeKind.enum.agent,
        position,
        title,
        agentId: null,
        repoAgent: null,
        machineAgent: null,
        instructions: '',
        inputs: [],
        lastRunNotes: false,
        extraTools: [],
        milestones: [],
        rules: [],
        checks: [],
        repositories: null,
        repos: null,
        memories: [],
        canSaveMemories: false,
        maySplit: false,
        mayUpdateTicket: false,
        outputs: [{ key: 'done', label: 'Done', fields: [{ name: 'summary', description: '' }] }],
    };
}

/** A "Write tests" block: the QA agent writes tests as drafts of the ticket and runs each once. */
export function newWriteTestsBlock({ position, title }: NewNodeOptions): AgentNode {
    return newWriteTestsNode(newNodeId('agent'), position, title);
}

/** A "Run tests" block: runs the related tests; its output comes from the results. */
export function newRunTestsBlock({ position, title }: NewNodeOptions): AgentNode {
    return newRunTestsNode(newNodeId('agent'), position, title);
}

export function newPersonNode({ position, title }: NewNodeOptions): PersonNode {
    return {
        id: newNodeId('person'),
        kind: PipelineNodeKind.enum.person,
        position,
        title,
        who: '',
        question: '',
        outputs: [
            {
                key: PERSON_ANSWERED_KEY,
                label: 'Answered',
                fields: [{ name: 'answer', description: '' }],
            },
            { key: PERSON_CANCEL_KEY, label: 'Cancel', fields: [] },
        ],
    };
}

export function newConditionNode({ position, title }: NewNodeOptions): ConditionNode {
    return {
        id: newNodeId('condition'),
        kind: PipelineNodeKind.enum.condition,
        position,
        title,
        expression: '',
        branches: [],
    };
}

export function newDoneNode(position: PipelinePosition): DoneNode {
    return { id: newNodeId('done'), kind: PipelineNodeKind.enum.done, position };
}

/** A sub-pipeline's Output node, finishing with the output `output`. */
export function newOutputNode(position: PipelinePosition, output: string): OutputNode {
    return { id: newNodeId('output'), kind: PipelineNodeKind.enum.output, position, output };
}

export function newLibraryBlockNode(
    block: Block,
    { position, title }: NewNodeOptions,
): LibraryBlockNode {
    return {
        id: newNodeId('block'),
        kind: PipelineNodeKind.enum.block,
        position,
        title,
        blockId: block.id,
        inputs: block.inputs.map(({ name }) => ({ name, value: '' })),
        repository: null,
        repos: null,
    };
}

/** A condition's outputs, by key, for its two ports. */
export const CONDITION_KEYS = [CONDITION_NO_KEY, CONDITION_YES_KEY] as const;

/**
 * The editor on another map (an Ask AI change applied, or undone): blocks that stay keep what
 * the canvas measured of them; nothing is selected; it counts as unsaved.
 */
export function replaceGraph(state: EditorState, graph: PipelineGraph, dirty = true): EditorState {
    const measured = new Map(state.flow.map((node) => [node.id, node]));
    return {
        graph,
        flow: graph.nodes.map((node) => {
            const known = measured.get(node.id);
            return known === undefined
                ? flowNodeOf(node)
                : { ...known, position: node.position, selected: false };
        }),
        selectedId: null,
        dirty,
    };
}
