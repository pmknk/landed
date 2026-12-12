import type { PipelineOutputTone, PipelinePosition } from '@landed/contracts';
import {
    BaseEdge,
    EdgeLabelRenderer,
    getSmoothStepPath,
    Position,
    useReactFlow,
    type Edge,
    type EdgeProps,
} from '@xyflow/react';
import {
    useEffect,
    useRef,
    useState,
    type KeyboardEvent,
    type PointerEvent,
    type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMap } from '../model/map-context';

/** What a wire draws: its colour by the output's tone, and whether it goes back. */
export interface WireData extends Record<string, unknown> {
    readonly tone: PipelineOutputTone;
    readonly loop: boolean;
    readonly maxLoops: number | null;
    /** Where its middle was dragged to: an offset from its usual place; null if never. */
    readonly bend?: PipelinePosition | null;
}

export type MapWire = Edge<WireData, 'wire'>;

/** The one edge type the canvas draws. */
export const MAP_EDGE_TYPE = 'wire';

/** A wire's stroke, by its output's tone. */
export const WIRE_COLOR: Record<PipelineOutputTone, string> = {
    output: 'var(--wire-output)',
    passed: 'var(--wire-passed)',
    failed: 'var(--wire-failed)',
};

/**
 * A wire as a step path with rounded corners: solid when it goes on, dashed when it goes back,
 * with its "max N" badge (red for a Failed output's).
 */
export function MapEdge({
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    markerEnd,
    data,
    selected,
}: EdgeProps<MapWire>) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const { trail, changeMarks, readOnly, onBendWire } = useMap();
    const [hovered, setHovered] = useState(false);
    const leaveTimer = useRef<number | null>(null);
    useEffect(
        () => () => {
            if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
        },
        [],
    );
    const hover = (on: boolean) => {
        if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
        leaveTimer.current = null;
        if (on) setHovered(true);
        // A short delay, so moving from the wire onto its grip doesn't hide the grip.
        else leaveTimer.current = window.setTimeout(() => setHovered(false), 200);
    };
    const mark = changeMarks?.edges[id];
    const loop = data?.loop ?? false;
    // On a ticket's map: the wires it followed stand out, the others fade.
    const taken = trail?.taken.has(id) ?? false;
    const faded = trail !== undefined && !taken;
    const loopCount = trail?.loopCounts.get(id) ?? 0;
    const tone = data?.tone ?? 'output';
    const shape = {
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: 6,
        offset: loop ? 26 : 14,
    };
    const bend = data?.bend ?? null;
    // The wire's usual route, or one through the point its middle was dragged to.
    const usual = getSmoothStepPath(shape);
    const [path, labelX, labelY] =
        bend === null || (bend.x === 0 && bend.y === 0)
            ? usual
            : bentPath(shape, usual[1] + bend.x, usual[2] + bend.y);
    const movable = !readOnly && onBendWire !== undefined && trail === undefined;
    const showGrip = movable && (hovered || selected === true);
    const badge = loop ? (
        <span
            className={`inline-flex h-5 items-center rounded-full border px-2 text-[0.6875rem] font-semibold whitespace-nowrap ${
                tone === 'failed'
                    ? 'border-err-line bg-err-bg text-err-text'
                    : 'border-info-line bg-info-bg text-info-text'
            }`}
        >
            {trail && data?.maxLoops
                ? t('map.loopCount', { count: loopCount, max: data.maxLoops })
                : data?.maxLoops
                  ? t('map.max', { count: data.maxLoops })
                  : t('map.maxMissing')}
        </span>
    ) : null;
    return (
        <g onPointerEnter={() => hover(true)} onPointerLeave={() => hover(false)}>
            <BaseEdge
                id={id}
                path={path}
                markerEnd={markerEnd}
                interactionWidth={14}
                style={{
                    stroke:
                        mark === 'new'
                            ? 'var(--ok-text)'
                            : mark === 'changed'
                              ? 'var(--warn-text)'
                              : taken && tone !== 'failed'
                                ? 'var(--primary)'
                                : WIRE_COLOR[tone],
                    strokeWidth: selected || taken || mark !== undefined ? 2.25 : 1.5,
                    strokeDasharray: mark === 'changed' || loop ? '5 4' : undefined,
                    opacity: faded ? 0.35 : 1,
                }}
            />
            {(badge !== null || movable) && (
                <EdgeLabelRenderer>
                    <div
                        style={{
                            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
                        }}
                        // Above the wires of a selected block, which React Flow raises to 1000.
                        className="absolute z-[1001]"
                        onPointerEnter={() => hover(true)}
                        onPointerLeave={() => hover(false)}
                    >
                        {movable && onBendWire ? (
                            <WireGrip
                                bend={bend}
                                visible={showGrip}
                                label={t('map.moveWire')}
                                onBend={(next) => onBendWire(id, next)}
                            >
                                {badge}
                            </WireGrip>
                        ) : (
                            <div className="pointer-events-none">{badge}</div>
                        )}
                    </div>
                </EdgeLabelRenderer>
            )}
        </g>
    );
}

type StepShape = Parameters<typeof getSmoothStepPath>[0];

/**
 * A step route that passes through (x, y): from the source to that point, then on to the
 * target, going through it up or down the way the wire travels (a step path's own centre
 * moves only one of its segments, or none on a wire that enters a block's side).
 */
function bentPath(shape: StepShape, x: number, y: number): [string, number, number] {
    const up = shape.targetY < shape.sourceY;
    const [first] = getSmoothStepPath({
        ...shape,
        targetX: x,
        targetY: y,
        targetPosition: up ? Position.Bottom : Position.Top,
    });
    const [second] = getSmoothStepPath({
        ...shape,
        sourceX: x,
        sourceY: y,
        sourcePosition: up ? Position.Top : Position.Bottom,
    });
    return [`${first}${second.replace(/^M/, 'L')}`, x, y];
}

/** How far an arrow key moves a wire's middle; with Shift, four times as far. */
const KEY_STEP = 10;

/**
 * The handle on a wire's middle: dragged, it moves the wire's route; a double click, or
 * Home, puts it back. On a wire that goes back it is the "max" badge itself; on the others,
 * a dot shown while the wire is hovered or selected.
 */
function WireGrip({
    bend,
    visible,
    label,
    onBend,
    children,
}: {
    readonly bend: PipelinePosition | null;
    readonly visible: boolean;
    readonly label: string;
    readonly onBend: (bend: PipelinePosition | null) => void;
    readonly children: ReactNode;
}) {
    const { getZoom } = useReactFlow();
    const drag = useRef<{ x: number; y: number; from: PipelinePosition; zoom: number } | null>(
        null,
    );
    // Whether the last press moved the wire: then its click doesn't also open the block.
    const moved = useRef(false);
    const down = (event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        moved.current = false;
        drag.current = {
            x: event.clientX,
            y: event.clientY,
            from: bend ?? { x: 0, y: 0 },
            zoom: getZoom(),
        };
    };
    const move = (event: PointerEvent<HTMLButtonElement>) => {
        const start = drag.current;
        if (start === null) return;
        if (Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 2) {
            moved.current = true;
        }
        onBend({
            x: Math.round(start.from.x + (event.clientX - start.x) / start.zoom),
            y: Math.round(start.from.y + (event.clientY - start.y) / start.zoom),
        });
    };
    const up = (event: PointerEvent<HTMLButtonElement>) => {
        drag.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };
    const key = (event: KeyboardEvent<HTMLButtonElement>) => {
        const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
        const from = bend ?? { x: 0, y: 0 };
        const moves: Record<string, PipelinePosition> = {
            ArrowLeft: { x: from.x - step, y: from.y },
            ArrowRight: { x: from.x + step, y: from.y },
            ArrowUp: { x: from.x, y: from.y - step },
            ArrowDown: { x: from.x, y: from.y + step },
        };
        const next = moves[event.key];
        if (next !== undefined) {
            event.preventDefault();
            onBend(next);
        } else if (event.key === 'Home') {
            event.preventDefault();
            onBend(null);
        }
    };
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onClick={(event) => {
                if (moved.current) event.stopPropagation();
            }}
            onDoubleClick={(event) => {
                event.stopPropagation();
                onBend(null);
            }}
            onKeyDown={key}
            className={`nodrag nopan pointer-events-auto flex cursor-grab touch-none items-center justify-center rounded-full active:cursor-grabbing focus-visible:shadow-focus focus-visible:outline-none ${
                children === null
                    ? `size-3.5 border-2 border-primary bg-background transition-opacity focus-visible:opacity-100 ${
                          visible ? 'opacity-100' : 'opacity-0'
                      }`
                    : ''
            }`}
        >
            {children}
        </button>
    );
}
