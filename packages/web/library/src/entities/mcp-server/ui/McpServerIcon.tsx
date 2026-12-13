import { PlugZap } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

export interface McpServerIconProps {
    /** `sm` 28px in tables and rows, `lg` 44px in the editor's header. */
    readonly size?: 'sm' | 'lg';
}

/** An MCP server's plug on an indigo tile. Decorative. */
export function McpServerIcon({ size = 'sm' }: McpServerIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} bg-info-bg text-info-text ${size === 'lg' ? 'size-11' : 'size-7 rounded-[8px]'}`}
        >
            <PlugZap className={size === 'lg' ? 'size-5' : 'size-3.5'} strokeWidth={1.9} />
        </span>
    );
}
