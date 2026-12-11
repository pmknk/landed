import { ResizeHandle } from '@landed/design-system';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { SIDE_PANEL_STEP, SIDE_PANEL_WIDTH } from '../model/side-panel-width';

export interface SidePanelProps {
    /** Its width beside the map, in CSS px, already within `max`. */
    readonly width: number;
    /** Its largest width now: what leaves the map its narrowest. */
    readonly max: number;
    readonly onResize: (width: number) => void;
    readonly onReset: () => void;
    /** The panel itself, an `aside` that fills the column and scrolls inside it. */
    readonly children: ReactNode;
}

/**
 * The column beside the map that holds the selected block's settings (or a flow's settings):
 * on wide windows (lg) it is `width` wide, with a resize handle on its start edge (drag, the
 * arrow keys, Home and End; a double click for the first width); on narrow ones it is the full
 * width below the map, without the handle.
 */
export function SidePanel({ width, max, onResize, onReset, children }: SidePanelProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    return (
        <div
            style={{ '--side-panel-w': `${width}px` } as CSSProperties}
            className="relative flex min-h-0 w-full flex-col lg:w-(--side-panel-w) lg:flex-none"
        >
            <ResizeHandle
                edge="start"
                value={width}
                min={SIDE_PANEL_WIDTH.min}
                max={max}
                step={SIDE_PANEL_STEP}
                onChange={onResize}
                onReset={onReset}
                label={t('inspector.resize')}
                className="hidden lg:block"
            />
            {children}
        </div>
    );
}
