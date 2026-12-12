import {
    FAILED_OUTPUT_KEY,
    isTicketFinished,
    loopEdgeIds,
    type NodeRunView,
    type PipelineNodeKind,
    type TicketDetail,
    type TicketNode,
} from '@landed/contracts';

/** One step of the run's path: a block's run, or a block the ticket is still to reach. */
export interface RunStep {
    /** The run's id; `next:<nodeId>` for a block still to come. */
    readonly key: string;
    readonly run: NodeRunView | null;
    readonly nodeId: string;
    readonly title: string;
    readonly kind: PipelineNodeKind;
    readonly node: TicketNode | undefined;
    /** 1 for the block's first run on the ticket, then 2… (a loop's tries). */
    readonly attempt: number;
    /** Whether its output took a wire that goes back (a loop's next try). */
    readonly wentBack: boolean;
    /**
     * A block still to come whose next block is not known yet: it has several outputs going on,
     * and the run takes the one it finishes with. The titles of the blocks it may go to.
     */
    readonly choices?: readonly string[];
}

/** A step key that is not a run: the continuous log of every step. */
export const ALL_STEPS = 'all';

/**
 * The run's path: every run of a block in the order they started (the Start block first, as
 * "When"), then, while the ticket is not over, the blocks of the main way after the last run
 * that it has still to reach (a loop's next try included), and Done.
 */
export function stepsOf(ticket: TicketDetail): RunStep[] {
    const nodeOf = (id: string) => ticket.nodes.find((node) => node.id === id);
    const steps: RunStep[] = ticket.runs.map((run) => ({
        key: run.id,
        run,
        nodeId: run.nodeId,
        title: run.title,
        kind: run.kind,
        node: nodeOf(run.nodeId),
        attempt: run.attempt,
        wentBack: run.finishedAt !== null && loopAfter(ticket, run) !== null,
    }));
    if (isTicketFinished(ticket.status) || ticket.status === 'draft') return steps;
    const tries = new Map<string, number>();
    for (const run of ticket.runs)
        tries.set(run.nodeId, Math.max(tries.get(run.nodeId) ?? 0, run.attempt));
    const upcoming = (id: string, choices?: readonly string[]): RunStep | null => {
        const node = ticket.graph.nodes.find((one) => one.id === id);
        if (node === undefined || node.kind === 'done') return null;
        return {
            key: `next:${id}`,
            run: null,
            nodeId: id,
            title: titleOf(ticket, id),
            kind: node.kind,
            node: nodeOf(id),
            attempt: (tries.get(id) ?? 0) + 1,
            wentBack: false,
            ...(choices === undefined ? {} : { choices }),
        };
    };
    for (const one of aheadOf(ticket)) {
        if (one.nodeId.startsWith('choice:')) {
            const id = one.nodeId.slice('choice:'.length);
            const node = ticket.graph.nodes.find((each) => each.id === id);
            if (node === undefined) continue;
            steps.push({
                key: `next:${one.nodeId}`,
                run: null,
                nodeId: id,
                title: '',
                kind: node.kind,
                node: undefined,
                attempt: 1,
                wentBack: false,
                choices: one.choices ?? [],
            });
            continue;
        }
        const step = upcoming(one.nodeId, one.choices);
        if (step !== null) steps.push(step);
    }
    const done = ticket.graph.nodes.find(({ kind }) => kind === 'done');
    if (done !== undefined && !ticket.runs.some(({ nodeId }) => nodeId === done.id)) {
        steps.push({
            key: `next:${done.id}`,
            run: null,
            nodeId: done.id,
            title: nodeOf(done.id)?.title ?? 'Done',
            kind: 'done',
            node: nodeOf(done.id),
            attempt: 1,
            wentBack: false,
        });
    }
    return steps;
}

/** Whether a block ever runs more than once on the ticket (its runs then say "try n"). */
export const hasTries = (ticket: TicketDetail, nodeId: string): boolean =>
    ticket.runs.some((run) => run.nodeId === nodeId && run.attempt > 1);

/** The step to open first: the one that runs or waits, else the last that ran. */
export function currentStep(steps: readonly RunStep[]): RunStep | undefined {
    const ran = steps.filter(
        ({ run }) => run !== null && run.kind !== 'start' && run.kind !== 'done',
    );
    return (
        ran.find(({ run }) => run?.status === 'running' || run?.status === 'waiting') ??
        ran.find(({ run }) => run?.status === 'queued') ??
        ran.at(-1)
    );
}

/**
 * Where the ticket went after a run when its output took a wire that goes back: the wire's
 * target, how it runs again (in the same session or fresh) and the try it starts.
 */
export function loopAfter(
    ticket: TicketDetail,
    run: NodeRunView,
): { targetTitle: string; resume: boolean; attempt: number; max: number | null } | null {
    if (run.output === null) return null;
    const loops = loopEdgeIds(ticket.graph);
    const edge = ticket.graph.edges.find(
        (one) => one.source === run.nodeId && one.sourceOutput === run.output && loops.has(one.id),
    );
    if (edge === undefined) return null;
    const index = ticket.runs.findIndex(({ id }) => id === run.id);
    const next = ticket.runs.slice(index + 1).find(({ nodeId }) => nodeId === edge.target);
    const target = ticket.nodes.find(({ id }) => id === edge.target);
    const tries = ticket.runs.filter(({ nodeId }) => nodeId === edge.target).length;
    return {
        targetTitle: target?.title ?? edge.target,
        resume: edge.returnMode === 'resume',
        attempt: next?.attempt ?? tries + 1,
        max: edge.maxLoops === null ? null : edge.maxLoops + 1,
    };
}

/** A block's title on the ticket's map, else its id. */
function titleOf(ticket: TicketDetail, id: string): string {
    const node = ticket.nodes.find((one) => one.id === id);
    if (node !== undefined) return node.title;
    const graphNode = ticket.graph.nodes.find((one) => one.id === id);
    return graphNode !== undefined && 'title' in graphNode ? graphNode.title : id;
}

/** A block still to come, or (`choices` without a block) the blocks a running one may go to. */
interface Ahead {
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
function aheadOf(ticket: TicketDetail): Ahead[] {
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
    const titles = (ids: readonly string[]) => ids.map((id) => titleOf(ticket, id));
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
    const ahead: Ahead[] = [];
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
