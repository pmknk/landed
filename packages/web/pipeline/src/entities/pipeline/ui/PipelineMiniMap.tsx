import {
    ChangeMark,
    PipelineNodeKind,
    emptyPipelineGraph,
    loopEdgeIds,
    nodeTitle,
    type PipelineGraph,
    type PipelineNode,
} from '@landed/contracts';
import { useId } from 'react';

/** A block's box on the mini map, in map units, and the margin around the map. */
const BOX_HEIGHT = 60;
const MAX_BOX_WIDTH = 210;
const PADDING = 24;

/**
 * Where a block sits on the mini map. The editor's maps run top to bottom (outputs at the
 * bottom of a card, wires into its top); a card is wide and short, so the mini map lays the
 * same map out left to right: a block's row on the map becomes its column.
 */
function placeOf(node: PipelineNode): { x: number; y: number } {
    return { x: node.position.y * 1.6, y: node.position.x / 1.6 };
}

/** The fill and stroke of each kind of block, from the theme's tokens. */
function toneOf(node: PipelineNode): { fill: string; stroke: string } {
    switch (node.kind) {
        case PipelineNodeKind.enum.start:
        case PipelineNodeKind.enum.input:
            return { fill: 'var(--primary)', stroke: 'var(--primary)' };
        case PipelineNodeKind.enum.done:
        case PipelineNodeKind.enum.output:
            return { fill: 'var(--ok-bg)', stroke: 'var(--ok-line)' };
        case PipelineNodeKind.enum.agent:
            return { fill: 'var(--info-bg)', stroke: 'var(--info-line)' };
        case PipelineNodeKind.enum.person:
            return { fill: 'var(--warn-bg)', stroke: 'var(--warn-line)' };
        case PipelineNodeKind.enum.condition:
            return { fill: 'var(--mod-bg)', stroke: 'var(--line-3)' };
        default:
            return { fill: 'var(--muted-bg)', stroke: 'var(--line-3)' };
    }
}

export interface PipelineMiniMapProps {
    /** The map; null (never saved) draws only When. */
    readonly graph: PipelineGraph | null;
    /** What a screen reader hears, e.g. "Map of Feature: When, Spec, Implement, Done". */
    readonly label: string;
    /** The block ids to show as passed and the one the ticket is at, if any. */
    readonly passed?: ReadonlySet<string>;
    readonly current?: string | null;
    /** Blocks and wires a change adds (outlined green, "NEW") or changes (amber), by id. */
    readonly marks?: {
        readonly nodes: Readonly<Record<string, ChangeMark>>;
        readonly edges: Readonly<Record<string, ChangeMark>>;
    };
    /** The short tag on a new block ("NEW"), translated by the caller. */
    readonly newLabel?: string;
    readonly className?: string;
}

/** The colour a change mark draws in. */
const markColor = (mark: ChangeMark | undefined): string | undefined =>
    mark === ChangeMark.New
        ? 'var(--ok-text)'
        : mark === ChangeMark.Changed
          ? 'var(--warn-text)'
          : undefined;

/**
 * A pipeline's map, small and read-only: its blocks as boxes at their places on the map, with
 * their titles, and its wires as curves (the ones that go back dashed). It is one image for
 * assistive technology, named by `label`.
 */
export function PipelineMiniMap({
    graph,
    label,
    passed,
    current = null,
    marks,
    newLabel = 'NEW',
    className = '',
}: PipelineMiniMapProps) {
    const titleId = useId();
    const shown = graph ?? emptyPipelineGraph();
    const nodes = shown.nodes;
    const edges = shown.edges;
    const loops = loopEdgeIds(shown);
    const places = new Map(nodes.map((node) => [node.id, placeOf(node)]));
    const columns = [...new Set([...places.values()].map(({ x }) => x))].sort((a, b) => a - b);
    const gap = columns.slice(1).reduce((min, x, index) => {
        const step = x - (columns[index] ?? x);
        return step > 0 ? Math.min(min, step) : min;
    }, Infinity);
    const boxWidth = Number.isFinite(gap) ? Math.min(MAX_BOX_WIDTH, gap * 0.78) : MAX_BOX_WIDTH;
    const xs = [...places.values()].map(({ x }) => x);
    const ys = [...places.values()].map(({ y }) => y);
    const minX = xs.length > 0 ? Math.min(...xs) : 0;
    const minY = ys.length > 0 ? Math.min(...ys) : 0;
    const maxX = xs.length > 0 ? Math.max(...xs) + boxWidth : boxWidth;
    const maxY = ys.length > 0 ? Math.max(...ys) + BOX_HEIGHT : BOX_HEIGHT;
    const width = Math.max(maxX - minX + PADDING * 2, 640);
    const height = Math.max(maxY - minY + PADDING * 2, 150);
    const offsetX = PADDING - minX + (width - (maxX - minX + PADDING * 2)) / 2;
    const offsetY = PADDING - minY + (height - (maxY - minY + PADDING * 2)) / 2;
    const at = (id: string) => {
        const place = places.get(id);
        return place === undefined ? undefined : { x: place.x + offsetX, y: place.y + offsetY };
    };
    const dimmed = passed !== undefined;
    const maxChars = Math.max(4, Math.floor((boxWidth - 56) / 14));
    return (
        <svg
            role="img"
            aria-labelledby={titleId}
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="xMidYMid meet"
            className={`block w-full ${className}`}
        >
            <title id={titleId}>{label}</title>
            {edges.map((edge) => {
                const source = at(edge.source);
                const target = at(edge.target);
                if (source === undefined || target === undefined) return null;
                const back = loops.has(edge.id) || target.x <= source.x;
                const x1 = source.x + boxWidth;
                const y1 = source.y + BOX_HEIGHT / 2;
                const x2 = target.x;
                const y2 = target.y + BOX_HEIGHT / 2;
                const bend = Math.max(30, Math.abs(x2 - x1) / 2);
                const d = back
                    ? `M ${source.x + boxWidth / 2} ${source.y + BOX_HEIGHT} C ${source.x + boxWidth / 2} ${source.y + BOX_HEIGHT + 70}, ${target.x + boxWidth / 2} ${target.y + BOX_HEIGHT + 70}, ${target.x + boxWidth / 2} ${target.y + BOX_HEIGHT}`
                    : `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
                const lit =
                    !dimmed ||
                    (passed.has(edge.source) &&
                        (passed.has(edge.target) || edge.target === current));
                const marked = markColor(marks?.edges[edge.id]);
                return (
                    <path
                        key={edge.id}
                        d={d}
                        fill="none"
                        stroke={marked ?? (lit ? 'var(--faint)' : 'var(--line-2)')}
                        strokeWidth={marked ? 5 : 4}
                        strokeDasharray={
                            marks?.edges[edge.id] === ChangeMark.Changed
                                ? '14 8'
                                : back
                                  ? '10 8'
                                  : undefined
                        }
                    />
                );
            })}
            {nodes.map((node) => {
                const tone = toneOf(node);
                const place = at(node.id);
                if (place === undefined) return null;
                const { x, y } = place;
                const title =
                    node.kind === PipelineNodeKind.enum.start
                        ? 'When'
                        : (nodeTitle(node) ?? (node.kind === 'done' ? 'Done' : ''));
                const reached = !dimmed || passed.has(node.id) || node.id === current;
                const onStart =
                    node.kind === PipelineNodeKind.enum.start ||
                    node.kind === PipelineNodeKind.enum.input;
                const mark = marks?.nodes[node.id];
                const marked = markColor(mark);
                return (
                    <g key={node.id} opacity={reached ? 1 : 0.4}>
                        <rect
                            x={x}
                            y={y}
                            width={boxWidth}
                            height={BOX_HEIGHT}
                            rx={14}
                            fill={onStart ? 'var(--raised)' : tone.fill}
                            stroke={
                                marked ?? (node.id === current ? 'var(--primary)' : tone.stroke)
                            }
                            strokeWidth={marked ? 5 : node.id === current ? 6 : 3}
                            strokeDasharray={marked ? '12 7' : undefined}
                        />
                        {mark === ChangeMark.New && (
                            <g>
                                <rect
                                    x={x + boxWidth - 78}
                                    y={y - 16}
                                    width={70}
                                    height={28}
                                    rx={14}
                                    fill="var(--ok-text)"
                                />
                                <text
                                    x={x + boxWidth - 43}
                                    y={y + 4}
                                    fontSize={18}
                                    fontWeight={700}
                                    textAnchor="middle"
                                    fill="var(--bg)"
                                >
                                    {newLabel}
                                </text>
                            </g>
                        )}
                        <rect
                            x={x + 14}
                            y={y + 16}
                            width={28}
                            height={28}
                            rx={7}
                            fill={tone.fill}
                            stroke={tone.stroke}
                            strokeWidth={2}
                        />
                        <text
                            x={x + 54}
                            y={y + BOX_HEIGHT / 2 + 9}
                            fontSize={26}
                            fontWeight={600}
                            fill="var(--text)"
                        >
                            {title.length > maxChars ? `${title.slice(0, maxChars - 1)}…` : title}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

/** What the mini map of a pipeline is called: its name and its blocks' titles, left to right. */
export function mapLabelOf(name: string, graph: PipelineGraph | null): string {
    const titles = (graph?.nodes ?? [])
        .slice()
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
        .map((node) =>
            node.kind === PipelineNodeKind.enum.start
                ? 'When'
                : (nodeTitle(node) ?? (node.kind === 'done' ? 'Done' : '')),
        )
        .filter((title) => title !== '');
    return `${name}: ${titles.join(', ')}`;
}
