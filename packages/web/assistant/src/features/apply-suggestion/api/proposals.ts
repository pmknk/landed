import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChatConversation, ChatPersonalSettings } from '@landed/contracts';
import { ApiError, useApiClient } from '@landed/web-shell';
import { CHAT_QUERY_ROOT, chatPath, chatQueries, conversationPath } from '../../../entities/chat';

const messagePath = (workspaceId: string, conversationId: string, messageId: string) =>
    `${conversationPath(workspaceId, conversationId)}/messages/${encodeURIComponent(messageId)}`;

/** Whether Apply was refused because a warning was not confirmed. */
export const needsConfirmation = (error: unknown): boolean =>
    error instanceof ApiError && error.code === 'ProposalNeedsConfirmation';

/**
 * Applies proposals of one answer through the API, as the person, in the order given
 * (`confirmed` after the person confirmed the warnings; `auto` for auto-apply), or puts applied
 * ones back. Everything is read again afterwards: a proposal may change any page.
 */
export function useProposalMutations(input: {
    workspaceId: string;
    conversationId: string;
    messageId: string;
}) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const path = messagePath(input.workspaceId, input.conversationId, input.messageId);
    // Not awaited: the buttons are free again as soon as the API answered.
    const settle = () => {
        void queryClient.invalidateQueries();
    };
    const apply = useMutation({
        mutationFn: (body: { suggestionIds: string[]; confirmed?: boolean; auto?: boolean }) =>
            api.post(`${path}/apply`, body, ChatConversation),
        onSettled: settle,
    });
    const undo = useMutation({
        mutationFn: (suggestionIds: string[]) =>
            api.post(`${path}/undo`, { suggestionIds }, ChatConversation),
        onSettled: settle,
    });
    return { apply, undo };
}

/** The person's own Ask AI settings, and saving them. */
export function usePersonalChatSettings(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const query = useQuery(chatQueries.mySettings(api, workspaceId));
    const save = useMutation({
        mutationFn: (settings: ChatPersonalSettings) =>
            api.put(`${chatPath(workspaceId)}/my-settings`, settings, ChatPersonalSettings),
        onSuccess: (saved) =>
            queryClient.setQueryData(chatQueries.mySettings(api, workspaceId).queryKey, saved),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT }),
    });
    return { query, save };
}
