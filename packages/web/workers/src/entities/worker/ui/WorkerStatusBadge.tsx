import { WorkerStatus } from '@landed/contracts';
import { Badge, type BadgeProps } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** Each status's look: online green and live, waiting amber and breathing, offline muted. */
const STATUS_LOOK: Record<WorkerStatus, Pick<BadgeProps, 'variant' | 'dot'>> = {
    [WorkerStatus.enum.online]: { variant: 'ok', dot: 'live' },
    [WorkerStatus.enum.waiting]: { variant: 'warn', dot: 'waiting' },
    [WorkerStatus.enum.offline]: { variant: 'neutral', dot: true },
};

export interface WorkerStatusBadgeProps {
    readonly status: WorkerStatus;
}

/** The worker's status as a word on a pill; the colour and the dot only repeat it. */
export function WorkerStatusBadge({ status }: WorkerStatusBadgeProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    return <Badge {...STATUS_LOOK[status]}>{t(`status.${status}`)}</Badge>;
}
