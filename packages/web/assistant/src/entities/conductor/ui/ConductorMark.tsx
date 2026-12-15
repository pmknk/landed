import { Compass } from 'lucide-react';
import { cx } from '../../../shared/lib/cx';

export interface ConductorMarkProps {
    /** `tile`: the small square of the top bar; `hero`: the start screen's tile. */
    readonly size?: 'tile' | 'hero';
}

/** Conductor's mark: a compass on the primary tile (top bar) or a soft tile (start screen). */
export function ConductorMark({ size = 'tile' }: ConductorMarkProps) {
    return (
        <span
            aria-hidden="true"
            className={cx(
                'inline-flex shrink-0 items-center justify-center',
                size === 'tile'
                    ? 'size-6 rounded-[6px] bg-primary text-primary-foreground'
                    : 'size-14 rounded-[14px] bg-info-bg text-primary',
            )}
        >
            <Compass className={size === 'tile' ? 'size-3.5' : 'size-6'} strokeWidth={2.2} />
        </span>
    );
}
