import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChatConversation, type SendChatMessageInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { CHAT_QUERY_ROOT, chatPath, chatQueries, conversationPath } from '../../../entities/chat';

/** `POST …/chat/messages`: sends a message; the conversation as it is now, with its answer queued. */
export function useSendChatMessage(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SendChatMessageInput) =>
            api.post(`${chatPath(workspaceId)}/messages`, input, ChatConversation),
        onSuccess: async (conversation) => {
            queryClient.setQueryData(
                chatQueries.detail(api, workspaceId, conversation.id).queryKey,
                conversation,
            );
            await queryClient.invalidateQueries({
                queryKey: chatQueries.list(api, workspaceId).queryKey,
            });
        },
    });
}

/** `POST …/conversations/:id/stop`: stops the answer being written. */
export function useStopChat(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (conversationId: string) =>
            api.post(`${conversationPath(workspaceId, conversationId)}/stop`, {}, ChatConversation),
        onSuccess: (conversation) => {
            queryClient.setQueryData(
                chatQueries.detail(api, workspaceId, conversation.id).queryKey,
                conversation,
            );
        },
    });
}

/** `DELETE …/conversations/:id`: deletes one of the person's conversations. */
export function useDeleteConversation(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (conversationId: string) =>
            api.delete(conversationPath(workspaceId, conversationId)),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT }),
    });
}
