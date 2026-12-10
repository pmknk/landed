import { useMutation, useQueryClient } from '@tanstack/react-query';
import { InboxItem, type AnswerInboxItemInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { INBOX_QUERY_ROOT, inboxItemApiPath } from '../../../entities/inbox';
import { TICKET_QUERY_ROOT } from '../../../entities/ticket';

/**
 * `POST …/inbox/:itemId/answer`: answers a question. `409` `InboxItemClosed` when someone
 * answered first; `422` `InvalidAnswer` without an output, its fields or text. The Inbox and
 * the tickets are read again.
 */
export function useAnswerInboxItem(workspaceId: string, itemId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: AnswerInboxItemInput) =>
            api.post(`${inboxItemApiPath(workspaceId, itemId)}/answer`, input, InboxItem),
        onSettled: () => {
            void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_ROOT });
            void queryClient.invalidateQueries({ queryKey: TICKET_QUERY_ROOT });
        },
    });
}
