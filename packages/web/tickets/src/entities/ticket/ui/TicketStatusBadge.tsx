import type { TicketStatus, TicketWaitingOn } from '@landed/contracts';
import { Badge, type BadgeProps } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

const VARIANT: Record<TicketStatus, NonNullable<BadgeProps['variant']>> = {
    draft: 'neutral',
    running: 'info',
    waiting: 'warn',
    stuck: 'err',
    done: 'ok',
    stopped: 'neutral',
};

export interface TicketStatusBadgeProps {
    readonly status: TicketStatus;
    readonly waitingOn: TicketWaitingOn | null;
    /** The pipeline it runs, said after its status ("Running · Bug fix"); not for a draft. */
    readonly pipelineName?: string | null;
}

/** Where a ticket is, as a word on a pill: Running, Waits for a person, Stuck, Done… */
export function TicketStatusBadge({ status, waitingOn, pipelineName }: TicketStatusBadgeProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const state =
        status === 'waiting' && waitingOn !== null
            ? t(`status.waiting_${waitingOn}`)
            : t(`status.${status}`);
    const word =
        pipelineName && status !== 'draft'
            ? t('status.withPipeline', { status: state, pipeline: pipelineName })
            : state;
    return (
        <Badge
            variant={VARIANT[status]}
            dot={status === 'running' ? 'live' : status === 'waiting' ? 'waiting' : true}
        >
            {word}
        </Badge>
    );
}
