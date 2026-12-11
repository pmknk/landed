import type { PipelineOutputTone } from '@landed/contracts';
import {
    BaseEdge,
    EdgeLabelRenderer,
    getSmoothStepPath,
    type Edge,
    type EdgeProps,
} from '@xyflow/react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMap } from '../model/map-context';

/** What a wire draws: its colour by the output's tone, and whether it goes back. */
export interface WireData extends Record<string, unknown> {
    readonly tone: PipelineOutputTone;
    readonly loop: boolean;
    readonly maxLoops: number | null;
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
    const { trail, changeMarks } = useMap();
    const mark = changeMarks?.edges[id];
    const loop = data?.loop ?? false;
    // On a ticket's map: the wires it followed stand out, the others fade.
    const taken = trail?.taken.has(id) ?? false;
    const faded = trail !== undefined && !taken;
    const loopCount = trail?.loopCounts.get(id) ?? 0;
    const tone = data?.tone ?? 'output';
    const [path, labelX, labelY] = getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: 6,
        offset: loop ? 26 : 14,
    });
    return (
        <>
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
            {loop && (
                <EdgeLabelRenderer>
                    <span
                        style={{
                            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
                        }}
                        className={`pointer-events-none absolute inline-flex h-5 items-center rounded-full border px-2 text-[0.6875rem] font-semibold whitespace-nowrap ${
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
                </EdgeLabelRenderer>
            )}
        </>
    );
}
