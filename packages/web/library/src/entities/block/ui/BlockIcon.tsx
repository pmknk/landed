import { ICON_TILE } from '../../../shared/ui/text-styles';
import { BLOCK_LOOK, type BlockLook } from '../model/block-look';

export interface BlockIconProps {
    /** A block's kind, or a built-in piece. */
    readonly look: BlockLook;
    /** `sm` 28px in rows, `md` 36px in lists and cards, `lg` 44px in the editor's header. */
    readonly size?: 'sm' | 'md' | 'lg';
}

const TILE = { sm: 'size-7 rounded-[8px]', md: 'size-9', lg: 'size-11' } as const;
const GLYPH = { sm: 'size-3.5', md: 'size-[1.125rem]', lg: 'size-5' } as const;

/** A block's kind as an icon on a tinted tile: a globe for HTTP, a prompt for a script. Decorative. */
export function BlockIcon({ look, size = 'md' }: BlockIconProps) {
    const { icon: Icon, tone } = BLOCK_LOOK[look];
    return (
        <span aria-hidden="true" className={`${ICON_TILE} ${TILE[size]} ${tone}`}>
            <Icon className={GLYPH[size]} strokeWidth={1.8} />
        </span>
    );
}
