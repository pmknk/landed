import { useQueries } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { ticketQueries } from '../api/ticket.queries';

/**
 * For the navigation: the projects that have tickets running now, each with its words
 * ("2 tickets running"); a project with none is left out. Each project's list of running
 * tickets is read, and read again as lists are.
 */
export function useRunningTickets(
    workspaceId: string,
    projectIds: readonly string[],
): ReadonlyMap<string, string> {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const lists = useQueries({
        queries: projectIds.map((projectId) =>
            ticketQueries.list(api, workspaceId, projectId, 'running'),
        ),
    });
    const running = new Map<string, string>();
    projectIds.forEach((projectId, index) => {
        const count = lists[index]?.data?.tickets.length ?? 0;
        if (count > 0) running.set(projectId, t('nav.running', { count }));
    });
    return running;
}
