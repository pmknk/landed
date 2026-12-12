import { FAILED_OUTPUT_KEY, loopEdgeIds, type TicketDetail } from '@landed/contracts';

/** A block's title on the ticket's map, else its id. */
export function titleOnMap(ticket: TicketDetail, id: string): string {
    const node = ticket.nodes.find((one) => one.id === id);
    if (node !== undefined) return node.title;
    const graphNode = ticket.graph.nodes.find((one) => one.id === id);
    return graphNode !== undefined && 'title' in graphNode ? graphNode.title : id;
}

/** A block still to come, or (`choices` without a block) the blocks a running one may go to. */
export interface PathAhead {
    readonly nodeId: string;
    readonly choices?: readonly string[];
}

/**
 * The blocks the ticket is still to reach, from where it is: after the last run, along the
 * wire of the output it finished with (a loop's next try included), or, while a block runs or
 * waits, after that block. A block with one way on is followed; at a block whose outputs go to
 * different blocks the path stops — which one it takes is known only when it finishes — with
 * the blocks it may go to. Before any run: from the start.
 */
export function pathAheadOf(ticket: TicketDetail): PathAhead[] {
    const graph = ticket.graph;
    const loops = loopEdgeIds(graph);
    const forward = (id: string): string[] => [
        ...new Set(
            graph.edges
                .filter(
                    (edge) =>
                        edge.source === id &&
                        edge.sourceOutput !== FAILED_OUTPUT_KEY &&
                        !loops.has(edge.id),
                )
                .map(({ target }) => target),
        ),
    ];
    const titles = (ids: readonly string[]) => ids.map((id) => titleOnMap(ticket, id));
    const last = ticket.runs.at(-1);
    let next: string[];
    if (last === undefined) {
        const start = graph.nodes.find(({ kind }) => kind === 'start');
        next = start === undefined ? [] : forward(start.id);
    } else if (last.finishedAt !== null && last.output !== null) {
        const edge = graph.edges.find(
            (one) => one.source === last.nodeId && one.sourceOutput === last.output,
        );
        next = edge === undefined ? [] : [edge.target];
    } else {
        next = forward(last.nodeId);
    }
    const ahead: PathAhead[] = [];
    const seen = new Set<string>();
    while (next.length > 0) {
        if (next.length > 1) {
            const from = ahead.at(-1);
            if (from === undefined) {
                // The block that runs now picks one of these when it finishes.
                ahead.push({ nodeId: `choice:${last?.nodeId ?? ''}`, choices: titles(next) });
            } else {
                ahead[ahead.length - 1] = { nodeId: from.nodeId, choices: titles(next) };
            }
            break;
        }
        const [id] = next;
        if (id === undefined || seen.has(id)) break;
        seen.add(id);
        ahead.push({ nodeId: id });
        next = forward(id);
    }
    return ahead;
}
