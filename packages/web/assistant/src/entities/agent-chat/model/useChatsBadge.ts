import { useQuery } from '@tanstack/react-query';
import { useApiClient, type PageBadge } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { agentChatQueries } from '../api/agent-chat.queries';

/** The Chats link's badge: how many of the person's chats wait for them; none while none do. */
export function useChatsBadge(workspaceId: string): PageBadge | undefined {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const { data } = useQuery(agentChatQueries.list(api, workspaceId));
    const count = data?.waiting ?? 0;
    return count > 0 ? { count, label: t('chats.badge', { count }) } : undefined;
}
