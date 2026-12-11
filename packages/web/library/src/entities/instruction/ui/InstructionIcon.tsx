import { ScrollText } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

export interface InstructionIconProps {
    /** `sm` 28px in tables and rows, `lg` 44px in the editor's header. */
    readonly size?: 'sm' | 'lg';
}

/** An instruction's scroll on a teal tile. Decorative. */
export function InstructionIcon({ size = 'sm' }: InstructionIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} bg-ok-bg text-ok-text ${size === 'lg' ? 'size-11' : 'size-7 rounded-[8px]'}`}
        >
            <ScrollText className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.9} />
        </span>
    );
}
