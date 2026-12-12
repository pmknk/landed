import { Brain } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

export interface MemoryIconProps {
    /** `sm` 28px in tables and rows, `lg` 44px in the editor's header. */
    readonly size?: 'sm' | 'lg';
}

/** A memory's brain on a violet tile. Decorative. */
export function MemoryIcon({ size = 'sm' }: MemoryIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} bg-mod-bg text-mod-text ${size === 'lg' ? 'size-11' : 'size-7 rounded-[8px]'}`}
        >
            <Brain className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.9} />
        </span>
    );
}
