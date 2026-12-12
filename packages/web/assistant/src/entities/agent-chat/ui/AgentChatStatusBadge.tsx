import type { AgentChatStatus, AgentChatTicket } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { LoaderCircle, Ticket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface AgentChatStatusBadgeProps {
    readonly status: AgentChatStatus;
    readonly ticket: AgentChatTicket | null;
}

const VARIANT = {
    answering: 'info',
    waiting: 'warn',
    idle: 'neutral',
    ticket: 'ok',
} as const satisfies Record<AgentChatStatus, 'info' | 'warn' | 'neutral' | 'ok'>;

/** "Answering…", "Waiting for you", "Idle" or "Ticket WEB-201". */
export function AgentChatStatusBadge({ status, ticket }: AgentChatStatusBadgeProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <Badge variant={VARIANT[status]} className="whitespace-nowrap">
            {status === 'answering' && (
                <LoaderCircle aria-hidden="true" className="size-3 motion-safe:animate-spin" />
            )}
            {status === 'ticket' && <Ticket aria-hidden="true" className="size-3" />}
            {status === 'ticket' && ticket !== null
                ? t('chats.status.ticketKey', { key: `${ticket.key}-${ticket.number}` })
                : t(`chats.status.${status}`)}
        </Badge>
    );
}
