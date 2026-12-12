import type { TicketPriority } from '@landed/contracts';
import { Flag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

/** Each priority's tone: urgent and high stand out, low stays quiet. */
const TONES: Record<TicketPriority, string> = {
    urgent: 'border-err-line bg-err-bg text-err-text',
    high: 'border-warn-line bg-warn-bg text-warn-text',
    medium: 'border-info-line bg-info-bg text-info-text',
    low: 'border-line bg-surface text-text-2',
};

/** The order priorities sort in, most urgent first; none comes last. */
export const PRIORITY_ORDER: readonly TicketPriority[] = ['urgent', 'high', 'medium', 'low'];

/** A small chip with a ticket's priority; nothing when it has none. */
export function PriorityChip({ priority }: { readonly priority: TicketPriority | null }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (priority === null) return null;
    return (
        <span
            className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[0.75rem] font-medium ${TONES[priority]}`}
        >
            <Flag aria-hidden="true" className="size-3" />
            <span className="sr-only">{t('priority.label')} </span>
            {t(`priority.${priority}`)}
        </span>
    );
}
