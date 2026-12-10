import { Link } from '@tanstack/react-router';
import {
    PipelineNodeKind,
    loopEdgeIds,
    nodeTitle,
    type NodeOutput,
    type PipelineGraph,
    type PipelineNode,
} from '@landed/contracts';
import { Button } from '@landed/design-system';
import { Minimize2, SquarePen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK, type NodeLook } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMap, type MapFlow, type MapTrail } from '../model/map-context';

/** How much a flow's own map shrinks inside its opened block. */
const SCALE = 0.62;
/** A block's card inside the opened flow, in map units. */
const CARD = { width: 176, height: 50 } as const;
/** A pill's (Input, Output, New ticket, Done) size inside the opened flow. */
const PILL = { width: 150, height: 30 } as const;
/** The frame's padding around the flow's map, and its header's height. */
const PAD = 20;
const HEADER = 52;
/** The narrowest an opened flow is. */
const MIN_WIDTH = 420;

/** Where one block of the flow's map sits inside the frame. */
interface Box {
    readonly node: PipelineNode;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

const isPill = (node: PipelineNode): boolean =>
    node.kind === PipelineNodeKind.enum.start ||
    node.kind === PipelineNodeKind.enum.done ||
    node.kind === PipelineNodeKind.enum.input ||
    node.kind === PipelineNodeKind.enum.output;

/** The flow's map laid out small: each block's box, and how big the drawing is. */
function layoutOf(graph: PipelineGraph): {
    readonly boxes: ReadonlyMap<string, Box>;
    readonly width: number;
    readonly height: number;
} {
    const xs = graph.nodes.map(({ position }) => position.x);
    const ys = graph.nodes.map(({ position }) => position.y);
    const minX = Math.min(0, ...xs);
    const minY = Math.min(0, ...ys);
    const boxes = new Map<string, Box>();
    let width = 0;
    let height = 0;
    for (const node of graph.nodes) {
        const size = isPill(node) ? PILL : CARD;
        const x = (node.position.x - minX) * SCALE;
        const y = (node.position.y - minY) * SCALE;
        boxes.set(node.id, { node, x, y, ...size });
        width = Math.max(width, x + size.width);
        height = Math.max(height, y + size.height);
    }
    return { boxes, width, height };
}

/** An opened flow block's width on the map, in map units. */
export function flowOpenWidth(graph: PipelineGraph): number {
    return Math.max(MIN_WIDTH, Math.ceil(layoutOf(graph).width + 2 * PAD + 4));
}

/** Where a block inside an opened flow was left by the ticket. */
type InnerTrail = 'current' | 'failed' | 'visited' | 'unreached';

/** Where the ticket was on a block of the flow, by its namespaced id. */
export function innerTrailOf(trail: MapTrail, id: string): InnerTrail {
    if (trail.current !== null && (trail.current === id || trail.current.startsWith(`${id}/`))) {
        return 'current';
    }
    if (trail.failed.has(id)) return 'failed';
    return trail.visited.has(id) ? 'visited' : 'unreached';
}

const INNER_BORDER: Record<InnerTrail, string> = {
    current:
        'border-primary outline-2 outline-offset-1 outline-primary motion-safe:animate-[landed-pulse_1.8s_ease-out_infinite]',
    failed: 'border-err bg-err-bg',
    visited: 'border-[color-mix(in_oklab,var(--primary)_55%,var(--line))]',
    unreached: 'border-line opacity-45 saturate-50',
};

/**
 * A flow block opened in place, the same way as an opened agent: a dashed frame with "Flow ·
 * opened", its name, "Edit flow" and Collapse; inside, the flow's own map drawn small and
 * read-only, from its Input node to its Output nodes. On a ticket's map the blocks the ticket
 * ran inside the flow stand out, the one it is on pulses and those that failed are red; a click
 * on one shows its runs.
 */
export function MapFlowOpen({
    nodeId,
    title,
    flow,
    outputs,
    selected,
    invalid,
    current = false,
}: {
    readonly nodeId: string;
    readonly title: string;
    readonly flow: MapFlow;
    /** The flow block's outputs, along the bottom like a card's. */
    readonly outputs: readonly NodeOutput[];
    readonly selected: boolean;
    readonly invalid: boolean;
    /** On a ticket's map: the ticket is inside this flow now. */
    readonly current?: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const look = NODE_LOOK.subpipeline;
    const { boxes, width, height } = layoutOf(flow.graph);
    const loops = loopEdgeIds(flow.graph);
    const border = invalid
        ? 'border-err'
        : current
          ? 'border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_10%,transparent)]'
          : selected
            ? 'border-primary shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_12%,transparent)]'
            : 'border-line-3';
    const trail = map.trail;
    const innerId = (id: string) => `${nodeId}/${id}`;
    const takenOf = (source: string, output: string) =>
        trail === undefined
            ? false
            : trail.visited.has(innerId(source)) && trail.outputs?.get(innerId(source)) === output;

    return (
        <div
            className={`flex cursor-pointer flex-col rounded-[16px] border-2 border-dashed bg-[color-mix(in_oklab,var(--bg)_82%,transparent)] ${border}`}
        >
            <div className="flex items-center gap-2 px-3" style={{ height: HEADER }}>
                <span className="flex min-w-0 flex-1 flex-col leading-4">
                    <span
                        className={`truncate text-[0.625rem] font-semibold tracking-[0.06em] uppercase ${look.eyebrow}`}
                    >
                        {t('flowOpen.eyebrow')} ·{' '}
                        {t('flowOpen.blocks', { count: blockCountOf(flow.graph) })}
                    </span>
                    <span className="truncate text-[0.875rem] leading-5 font-semibold">
                        {title}
                        {flow.name !== title && (
                            <span className="font-normal text-muted-foreground">
                                {' '}
                                · {flow.name}
                            </span>
                        )}
                    </span>
                </span>
                <Button asChild variant="secondary" size="sm" className="nodrag h-7 text-[0.75rem]">
                    <Link
                        to="/flows/$flowId"
                        params={{ flowId: flow.id }}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <SquarePen aria-hidden="true" className="size-3.5!" />
                        {t('flowOpen.edit')}
                    </Link>
                </Button>
                {map.onToggleOpen && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="nodrag h-7 text-[0.75rem]"
                        onClick={(event) => {
                            event.stopPropagation();
                            map.onToggleOpen?.(nodeId);
                        }}
                    >
                        <Minimize2 aria-hidden="true" className="size-3.5!" />
                        {t('flowOpen.collapse')}
                    </Button>
                )}
            </div>
            <div
                role="group"
                aria-label={t('flowOpen.graphLabel', { name: flow.name })}
                className="relative mx-auto mb-3"
                style={{ width: width + 4, height: height + 8 }}
            >
                <svg
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 overflow-visible"
                    width={width + 4}
                    height={height + 8}
                >
                    {flow.graph.edges.map((edge) => {
                        const source = boxes.get(edge.source);
                        const target = boxes.get(edge.target);
                        if (source === undefined || target === undefined) return null;
                        const sx = source.x + source.width / 2;
                        const sy = source.y + source.height;
                        const tx = target.x + target.width / 2;
                        const ty = target.y;
                        const back = loops.has(edge.id) || ty <= sy;
                        const path = back
                            ? `M ${sx} ${sy} v 10 H ${Math.min(source.x, target.x) - 12} V ${ty + target.height / 2} H ${target.x}`
                            : `M ${sx} ${sy} V ${(sy + ty) / 2} H ${tx} V ${ty - 2}`;
                        const taken = takenOf(edge.source, edge.sourceOutput);
                        return (
                            <path
                                key={edge.id}
                                d={path}
                                fill="none"
                                strokeWidth={taken ? 1.8 : 1.2}
                                strokeDasharray={back ? '4 3' : undefined}
                                stroke={
                                    edge.sourceOutput === 'failed'
                                        ? 'var(--wire-failed)'
                                        : taken || trail === undefined
                                          ? 'var(--wire-output)'
                                          : 'var(--line-3)'
                                }
                            />
                        );
                    })}
                </svg>
                <ul className="contents">
                    {[...boxes.values()].map((box) => (
                        <InnerNode
                            key={box.node.id}
                            box={box}
                            id={innerId(box.node.id)}
                            outputLabels={flow.outputLabels}
                        />
                    ))}
                </ul>
            </div>
            <div className="flex h-7 border-t border-dashed border-line-3">
                {outputs.map((output) => (
                    <span
                        key={output.key}
                        className={`flex min-w-0 flex-1 items-center justify-center gap-1 px-1 text-[0.6875rem] font-semibold whitespace-nowrap ${OUTPUT_TONE[output.tone]}`}
                    >
                        <span
                            aria-hidden="true"
                            className="size-1.5 flex-none rounded-full bg-current"
                        />
                        <span className="truncate">{output.label}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}

/** Each output tone's label colour, as on a block's card. */
const OUTPUT_TONE: Record<NodeOutput['tone'], string> = {
    output: 'text-info-text',
    passed: 'text-ok-text',
    failed: 'text-err-text',
};

/** How many blocks a flow's map holds, its Input and Output nodes left out. */
const blockCountOf = (graph: PipelineGraph): number =>
    graph.nodes.filter(
        ({ kind }) => kind !== PipelineNodeKind.enum.input && kind !== PipelineNodeKind.enum.output,
    ).length;

/** One block of an opened flow, small: its tile, what it is and its title. */
function InnerNode({
    box,
    id,
    outputLabels,
}: {
    readonly box: Box;
    readonly id: string;
    readonly outputLabels: ReadonlyMap<string, string>;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const map = useMap();
    const { node } = box;
    const block =
        node.kind === PipelineNodeKind.enum.block && node.blockId !== null
            ? map.blocks.get(node.blockId)
            : undefined;
    const inner = block?.kind === 'subpipeline' ? map.flowOf?.(block.id) : undefined;
    const lookKey: NodeLook =
        node.kind === PipelineNodeKind.enum.block ? (block?.kind ?? 'subpipeline') : node.kind;
    const look = NODE_LOOK[lookKey];
    const Icon = look.icon;
    const name =
        node.kind === PipelineNodeKind.enum.input
            ? t('map.input')
            : node.kind === PipelineNodeKind.enum.output
              ? t('map.outputNamed', { name: outputLabels.get(node.output) ?? node.output })
              : node.kind === PipelineNodeKind.enum.done
                ? t('map.done')
                : node.kind === PipelineNodeKind.enum.start
                  ? t('map.newTicket')
                  : (nodeTitle(node) ?? node.id);
    const trail = map.trail;
    const state = trail === undefined ? undefined : innerTrailOf(trail, id);
    const eyebrow =
        node.kind === PipelineNodeKind.enum.block
            ? inner !== undefined
                ? t('map.flowEyebrow', { count: blockCountOf(inner.graph) })
                : block !== undefined
                  ? t(`kind.${block.kind}`)
                  : t('map.missingBlock')
            : node.kind === PipelineNodeKind.enum.agent
              ? t('map.agentEyebrow', {
                    agent:
                        (node.agentId === null ? undefined : map.agents.get(node.agentId))?.name ??
                        t('map.pickAgent'),
                })
              : node.kind === PipelineNodeKind.enum.condition
                ? t('kind.condition')
                : node.kind === PipelineNodeKind.enum.person
                  ? t('kind.person')
                  : '';
    const label = state === undefined ? name : t(`flowOpen.node.${state}`, { name });
    const style = { left: box.x + 2, top: box.y + 2, width: box.width, height: box.height };
    const clickable = trail?.onNodeClick !== undefined;
    const body = isPill(node) ? (
        <span
            className={`flex h-full items-center justify-center gap-1 rounded-full border px-2 text-[0.6875rem] font-semibold ${
                node.kind === PipelineNodeKind.enum.input || node.kind === 'start'
                    ? 'border-info-line bg-info-bg text-info-text'
                    : 'border-ok-line bg-ok-bg text-ok-text'
            } ${state ? INNER_BORDER[state] : ''}`}
        >
            <Icon aria-hidden="true" className="size-3 flex-none" strokeWidth={2} />
            <span className="truncate">{name}</span>
        </span>
    ) : (
        <span
            className={`flex h-full items-center gap-2 rounded-[9px] border bg-background px-2 shadow-[0_1px_2px_#0f10110f] ${
                state ? INNER_BORDER[state] : 'border-line'
            } ${inner !== undefined ? 'shadow-[3px_3px_0_-1px_var(--bg),3px_3px_0_0_var(--line-3)]' : ''}`}
        >
            <span
                aria-hidden="true"
                className={`inline-flex size-6 flex-none items-center justify-center rounded-[7px] ${look.tile}`}
            >
                <Icon className="size-3.5" strokeWidth={1.8} />
            </span>
            <span className="flex min-w-0 flex-col text-left leading-3.5">
                <span
                    className={`truncate text-[0.5625rem] font-semibold tracking-[0.06em] uppercase ${look.eyebrow}`}
                >
                    {eyebrow}
                </span>
                <span className="truncate text-[0.75rem] leading-4 font-semibold">{name}</span>
            </span>
        </span>
    );
    return (
        <li className="absolute" style={style} data-trail={state}>
            {clickable ? (
                <button
                    type="button"
                    aria-label={label}
                    className="nodrag block size-full rounded-[9px] focus-visible:outline-2 focus-visible:outline-primary"
                    onClick={(event) => {
                        event.stopPropagation();
                        trail?.onNodeClick?.(id);
                    }}
                >
                    {body}
                </button>
            ) : (
                <>
                    <span className="sr-only">{label}</span>
                    <span aria-hidden="true" className="block size-full">
                        {body}
                    </span>
                </>
            )}
        </li>
    );
}
