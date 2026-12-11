import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { clampSize, DOCK_SIZE, DOCK_STEP, type DockSide } from '../model/dock-state';

export interface ResizeHandleProps {
    readonly side: DockSide;
    readonly size: number;
    readonly onResize: (size: number) => void;
}

/**
 * The panel's inner edge: drag it, or focus it and use the arrow keys (Home and End for the
 * smallest and the largest size), to make the panel bigger or smaller.
 */
export function ResizeHandle({ side, size, onResize }: ResizeHandleProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const drag = useRef<{ start: number; size: number } | null>(null);
    const bounds = DOCK_SIZE[side];
    const horizontal = side === 'right';

    const position = (event: PointerEvent<HTMLDivElement>) =>
        horizontal ? event.clientX : event.clientY;

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { start: position(event), size };
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        if (drag.current === null) return;
        // The panel grows towards the start of the page: dragging left (or up) makes it bigger.
        onResize(clampSize(side, drag.current.size + drag.current.start - position(event)));
    };
    const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
        drag.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const grow = horizontal ? 'ArrowLeft' : 'ArrowUp';
        const shrink = horizontal ? 'ArrowRight' : 'ArrowDown';
        const next =
            event.key === grow
                ? size + DOCK_STEP
                : event.key === shrink
                  ? size - DOCK_STEP
                  : event.key === 'Home'
                    ? bounds.min
                    : event.key === 'End'
                      ? bounds.max
                      : null;
        if (next === null) return;
        event.preventDefault();
        onResize(clampSize(side, next));
    };

    return (
        <div
            role="separator"
            tabIndex={0}
            aria-label={t('panel.resize')}
            aria-orientation={horizontal ? 'vertical' : 'horizontal'}
            aria-valuemin={bounds.min}
            aria-valuemax={bounds.max}
            aria-valuenow={size}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onKeyDown={onKeyDown}
            className={
                horizontal
                    ? 'group absolute inset-y-0 start-0 z-10 w-2 -translate-x-1 cursor-col-resize touch-none outline-none'
                    : 'group absolute inset-x-0 top-0 z-10 h-2 -translate-y-1 cursor-row-resize touch-none outline-none'
            }
        >
            <span
                aria-hidden="true"
                className={
                    horizontal
                        ? 'absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-line-3 group-focus-visible:bg-ring'
                        : 'absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-transparent transition-colors group-hover:bg-line-3 group-focus-visible:bg-ring'
                }
            />
        </div>
    );
}
