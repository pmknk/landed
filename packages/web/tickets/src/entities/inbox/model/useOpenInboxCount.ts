import { useQuery } from '@tanstack/react-query';
import { useApiClient, type PageBadge } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { inboxQueries } from '../api/inbox.queries';

/** How many Inbox items of the workspace are open; 0 until it is known. */
export function useOpenInboxCount(workspaceId: string): number {
    const api = useApiClient();
    const { data } = useQuery(inboxQueries.list(api, workspaceId));
    return data?.counts.all ?? 0;
}

/** The Inbox link's badge: how many items are open, with its words; none while none are. */
export function useInboxBadge(workspaceId: string): PageBadge | undefined {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const count = useOpenInboxCount(workspaceId);
    return count > 0 ? { count, label: t('inbox.badge', { count }) } : undefined;
}
