import type { NodeOutput, PipelineNode } from '@landed/contracts';
import { MarkerType } from '@xyflow/react';
import type { EditorState } from '../model/editor-state';
import { MAP_EDGE_TYPE, WIRE_COLOR, type MapWire } from './MapEdge';
import { cardWidth } from './MapNode';

/**
 * React Flow's wires for the map: coloured by their output, dashed when they go back, and
 * then entering the target's side (the one facing the source) rather than its top.
 */
export function wiresOf(
    state: EditorState,
    outputsOf: (node: PipelineNode) => NodeOutput[],
    loops: ReadonlySet<string>,
    /** The width of the block opened in place, if this one is it; null otherwise. */
    openWidthOf: (node: PipelineNode) => number | null,
): MapWire[] {
    const byId = new Map(state.graph.nodes.map((node) => [node.id, node]));
    return state.graph.edges.flatMap((edge): MapWire[] => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        if (source === undefined || target === undefined) return [];
        const outputs = outputsOf(source);
        const output = outputs.find(({ key }) => key === edge.sourceOutput);
        if (output === undefined) return [];
        const loop = loops.has(edge.id);
        const sourceCenter =
            source.position.x + cardWidth(source, outputs.length, openWidthOf(source)) / 2;
        const targetCenter =
            target.position.x +
            cardWidth(target, outputsOf(target).length, openWidthOf(target)) / 2;
        const side = sourceCenter > targetCenter + 40 ? 'in-right' : 'in-left';
        const upward = target.position.y < source.position.y + 40;
        return [
            {
                id: edge.id,
                type: MAP_EDGE_TYPE,
                source: edge.source,
                target: edge.target,
                sourceHandle: edge.sourceOutput,
                targetHandle: loop || upward ? side : 'in',
                data: { tone: output.tone, loop, maxLoops: edge.maxLoops, bend: edge.bend ?? null },
                markerEnd: {
                    type: MarkerType.ArrowClosed,
                    color: WIRE_COLOR[output.tone],
                    width: 14,
                    height: 14,
                },
            },
        ];
    });
}
