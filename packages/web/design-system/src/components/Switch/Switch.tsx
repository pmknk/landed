import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export type SwitchProps = Omit<ComponentProps<'input'>, 'type' | 'role'>;

/**
 * An on/off control : a native checkbox with `role="switch"`, so Space toggles it,
 * forms submit it and a `<label>` names it. The thumb springs across the 32 × 18 track; the
 * track turns `primary` when on. In forced colours the track keeps a `CanvasText` edge and the
 * on thumb is `Highlight`.
 */
export function Switch({ className, ...props }: SwitchProps) {
    return (
        <span className={cn('relative inline-flex h-[18px] w-8 shrink-0', className)}>
            <input
                type="checkbox"
                role="switch"
                data-slot="switch"
                className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-full border border-line-3 bg-muted-bg transition-[background-color,border-color] duration-200 checked:border-primary checked:bg-primary focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent disabled:cursor-not-allowed disabled:opacity-50 forced-colors:border-[color:CanvasText]"
                {...props}
            />
            <span
                aria-hidden="true"
                className="pointer-events-none absolute top-[3px] left-[3px] size-3 rounded-full bg-muted-foreground transition-[transform,background-color] duration-300 ease-[var(--spring)] peer-checked:translate-x-3.5 peer-checked:bg-primary-foreground forced-colors:bg-[color:CanvasText] forced-colors:peer-checked:bg-[color:Highlight]"
            />
        </span>
    );
}
