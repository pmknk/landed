import { FlaskConical } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

export interface TestIconProps {
    /** `sm` 28px in tables and rows, `lg` 44px in a test's header. */
    readonly size?: 'sm' | 'lg';
}

/** A test's tile: a flask on the info tone. */
export function TestIcon({ size = 'sm' }: TestIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} bg-info-bg text-info-text ${size === 'lg' ? 'size-11' : 'size-7 rounded-[8px]'}`}
        >
            <FlaskConical className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.9} />
        </span>
    );
}
