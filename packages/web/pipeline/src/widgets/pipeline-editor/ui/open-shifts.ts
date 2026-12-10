import type { PipelineGraph } from '@landed/contracts';
import type { MapFlowNode } from '../model/editor-state';

/** The agent or flow block opened in place, and its size while it was closed. */
export interface OpenBlock {
    readonly id: string;
    readonly width: number;
    readonly height: number;
}

export type Shift = { readonly x: number; readonly y: number };

/**
 * How far each block moves while a block is open, so the opened one covers nothing: blocks
 * below it move down by how much taller it got, blocks beside it on its right move right by
 * how much wider. The graph keeps the positions as saved.
 */
export function shiftsFor(
    open: OpenBlock | null,
    openWidth: number | null,
    graph: PipelineGraph,
    flowNodes: readonly MapFlowNode[],
): ReadonlyMap<string, Shift> {
    const shifts = new Map<string, Shift>();
    if (open === null || openWidth === null) return shifts;
    const opened = graph.nodes.find(({ id }) => id === open.id);
    if (opened === undefined) return shifts;
    const measured = flowNodes.find(({ id }) => id === open.id)?.measured;
    const dx = Math.max(0, openWidth - open.width);
    const dy = Math.max(0, (measured?.height ?? open.height) - open.height);
    for (const node of graph.nodes) {
        if (node.id === open.id) continue;
        const below = node.position.y >= opened.position.y + open.height - 8;
        const right = !below && node.position.x >= opened.position.x + open.width - 8;
        if (below || right) shifts.set(node.id, { x: right ? dx : 0, y: below ? dy : 0 });
    }
    return shifts;
}
