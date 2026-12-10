import { useMutation, useQueryClient } from '@tanstack/react-query';
import { InboxItem, type ActOnInboxItemInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT, inboxItemApiPath } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT } from '../../../entities/ticket';

/**
 * `POST …/inbox/:itemId/act`: runs a stuck block again, continues along one of its outputs, or
 * stops the ticket. `409` `InboxItemClosed` when someone decided first. The Inbox and the
 * tickets are read again.
 */
export function useActOnInboxItem(workspaceId: string, itemId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: ActOnInboxItemInput) =>
            api.post(`${inboxItemApiPath(workspaceId, itemId)}/act`, input, InboxItem),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
        },
    });
}
