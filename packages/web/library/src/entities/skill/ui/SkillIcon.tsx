import { BookOpen } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

export interface SkillIconProps {
    /** `sm` 28px in tables and rows, `lg` 44px in the editor's header. */
    readonly size?: 'sm' | 'lg';
}

/** A skill's open book on an amber tile. Decorative. */
export function SkillIcon({ size = 'sm' }: SkillIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} bg-warn-bg text-warn-text ${size === 'lg' ? 'size-11' : 'size-7 rounded-[8px]'}`}
        >
            <BookOpen className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.9} />
        </span>
    );
}
