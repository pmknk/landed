import type { AgentTemplate } from '@landed/contracts';
import { Bot } from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';
import { agentTone } from '../model/agent-tone';

export interface AgentIconProps {
    readonly template: AgentTemplate | null;
    /** `md` 36px in lists, `lg` 44px in the editor's header. */
    readonly size?: 'md' | 'lg';
}

/** An agent's robot on a tile tinted by the Landed agent it was copied from. Decorative. */
export function AgentIcon({ template, size = 'md' }: AgentIconProps) {
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} ${size === 'lg' ? 'size-11' : 'size-9'} ${agentTone(template)}`}
        >
            <Bot className={size === 'lg' ? 'size-5' : 'size-[1.125rem]'} strokeWidth={1.8} />
        </span>
    );
}
