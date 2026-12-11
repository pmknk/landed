import {
    FAILED_OUTPUT_KEY,
    loopEdgeIds,
    PipelineNodeKind,
    type PipelineGraph,
    type PipelineNode,
} from '@landed/contracts';

/** A block with a title: every kind but Start and Done. */
export type TitledNode = Extract<PipelineNode, { title: string }>;

/**
 * The blocks a ticket passes on the pipeline's main way: from Start, along each block's first
 * output that does not fail or go back, without Start and Done.
 */
export function mainPathOf(graph: PipelineGraph): TitledNode[] {
    const loops = loopEdgeIds(graph);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const path: TitledNode[] = [];
    const seen = new Set<string>();
    let current = graph.nodes.find(({ kind }) => kind === PipelineNodeKind.enum.start);
    while (current !== undefined && !seen.has(current.id)) {
        seen.add(current.id);
        if ('title' in current) path.push(current);
        const from: string = current.id;
        const next = graph.edges.find(
            (edge) =>
                edge.source === from &&
                edge.sourceOutput !== FAILED_OUTPUT_KEY &&
                !loops.has(edge.id),
        );
        current = next === undefined ? undefined : byId.get(next.target);
    }
    return path;
}
