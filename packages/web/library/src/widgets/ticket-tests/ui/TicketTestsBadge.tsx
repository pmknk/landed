import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { ticketTestsCount, useTicketTests } from './TicketTestsPanel';

export interface TicketTestsBadgeProps {
    readonly workspaceId: string;
    readonly ticketId: string;
}

/**
 * The count on a ticket's Tests tab: its latest results and its test changes waiting; red when a
 * test failed. Nothing while there are none.
 */
export function TicketTestsBadge({ workspaceId, ticketId }: TicketTestsBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const tests = useTicketTests(workspaceId, ticketId);
    const count = ticketTestsCount(tests.data);
    if (count === 0) return null;
    const failed = (tests.data?.results ?? []).some(({ status }) => status === 'failed');
    return (
        <span
            className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-caption ${failed ? 'bg-err-bg text-err-text' : 'bg-muted-bg text-text-2'}`}
        >
            {count}
            {failed && <span className="sr-only"> {t('tests.ticket.failedNote')}</span>}
        </span>
    );
}
