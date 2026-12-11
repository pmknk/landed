import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '../../lib/cn';

export interface ResizeHandleProps {
    /**
     * The panel's edge the handle sits on: its start (left) edge for a panel at the right, its
     * top edge for a panel at the bottom, its end (right) edge for a panel at the left, such as
     * the navigation. Dragging away from the panel makes it bigger.
     */
    readonly edge: 'start' | 'end' | 'top';
    /** The panel's size in CSS px. */
    readonly value: number;
    readonly min: number;
    readonly max: number;
    /** How far one arrow key moves the edge, in CSS px. */
    readonly step?: number;
    /** The new size, already within `min` and `max`. */
    readonly onChange: (value: number) => void;
    /** On a double click: the panel back to its default size. */
    readonly onReset?: () => void;
    /** What the handle resizes, e.g. "Resize the block settings". */
    readonly label: string;
    readonly className?: string;
}

const clamp = (value: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(value, max)));

/**
 * A panel's resizable edge: a focusable `separator` with its size in `aria-valuenow`. Drag it
 * with the pointer (captured, so it keeps following outside the handle), or focus it and use
 * the arrow keys, Home (smallest) and End (largest); a double click calls `onReset`. It shows a
 * `col-resize` (or `row-resize`) cursor and a line on hover, while dragged and on keyboard
 * focus. Position it in a `relative` panel: it lies over the panel's edge, 8px wide.
 */
export function ResizeHandle({
    edge,
    value,
    min,
    max,
    step = 24,
    onChange,
    onReset,
    label,
    className,
}: ResizeHandleProps) {
    const drag = useRef<{ start: number; value: number } | null>(null);
    const vertical = edge !== 'top';
    // The pointer moving towards smaller coordinates makes a start or top edge's panel bigger
    // and an end edge's panel smaller; a right-to-left page swaps start and end.
    const towardsPanel = (target: Element) =>
        (vertical && getComputedStyle(target).direction === 'rtl' ? -1 : 1) *
        (edge === 'end' ? -1 : 1);

    const position = (event: PointerEvent<HTMLDivElement>) =>
        vertical ? event.clientX : event.clientY;

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { start: position(event), value };
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        if (drag.current === null) return;
        const moved = (drag.current.start - position(event)) * towardsPanel(event.currentTarget);
        onChange(clamp(drag.current.value + moved, min, max));
    };
    const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
        drag.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const rtl = vertical && towardsPanel(event.currentTarget) === -1;
        const grow = vertical ? (rtl ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp';
        const shrink = vertical ? (rtl ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown';
        const next =
            event.key === grow
                ? value + step
                : event.key === shrink
                  ? value - step
                  : event.key === 'Home'
                    ? min
                    : event.key === 'End'
                      ? max
                      : null;
        if (next === null) return;
        event.preventDefault();
        onChange(clamp(next, min, max));
    };

    return (
        <div
            role="separator"
            tabIndex={0}
            aria-label={label}
            aria-orientation={vertical ? 'vertical' : 'horizontal'}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            data-slot="resize-handle"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={() => {
                drag.current = null;
            }}
            onKeyDown={onKeyDown}
            onDoubleClick={onReset}
            className={cn(
                'group absolute z-10 touch-none outline-none select-none',
                edge === 'start'
                    ? 'inset-y-0 start-0 w-2 -translate-x-1 cursor-col-resize rtl:translate-x-1'
                    : edge === 'end'
                      ? 'inset-y-0 end-0 w-2 translate-x-1 cursor-col-resize rtl:-translate-x-1'
                      : 'inset-x-0 top-0 h-2 -translate-y-1 cursor-row-resize',
                className,
            )}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'absolute bg-transparent transition-colors duration-150 group-hover:bg-line-3 group-focus-visible:bg-ring group-active:bg-ring motion-reduce:transition-none forced-colors:group-hover:bg-[Highlight] forced-colors:group-focus-visible:bg-[Highlight] forced-colors:group-active:bg-[Highlight]',
                    vertical
                        ? 'inset-y-0 start-1/2 w-0.5 -translate-x-1/2 rtl:translate-x-1/2'
                        : 'inset-x-0 top-1/2 h-0.5 -translate-y-1/2',
                )}
            />
        </div>
    );
}
