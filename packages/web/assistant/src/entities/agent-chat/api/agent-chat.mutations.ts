import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    AgentChat,
    type AnswerAgentChatInput,
    type SendAgentChatMessageInput,
    type StartAgentChatInput,
    type UpdateAgentChatInput,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import {
    AGENT_CHAT_QUERY_ROOT,
    agentChatPath,
    agentChatQueries,
    agentChatsPath,
} from './agent-chat.queries';

/** Puts a chat the API answered with in the cache and refreshes the list. */
function useStoreChat(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return async (chat: AgentChat) => {
        queryClient.setQueryData(agentChatQueries.detail(api, workspaceId, chat.id).queryKey, chat);
        await queryClient.invalidateQueries({
            queryKey: agentChatQueries.list(api, workspaceId).queryKey,
        });
    };
}

/** `POST …/agent-chats`: a new chat with its first message. */
export function useStartAgentChat(workspaceId: string) {
    const api = useApiClient();
    const store = useStoreChat(workspaceId);
    return useMutation({
        mutationFn: (input: StartAgentChatInput) =>
            api.post(agentChatsPath(workspaceId), input, AgentChat),
        onSuccess: store,
    });
}

/** `POST …/agent-chats/:chatId/messages`: the next message. */
export function useSendAgentChatMessage(workspaceId: string, chatId: string) {
    const api = useApiClient();
    const store = useStoreChat(workspaceId);
    return useMutation({
        mutationFn: (input: SendAgentChatMessageInput) =>
            api.post(`${agentChatPath(workspaceId, chatId)}/messages`, input, AgentChat),
        onSuccess: store,
    });
}

/** `POST …/agent-chats/:chatId/answer`: the answer to the agent's open question. */
export function useAnswerAgentChat(workspaceId: string, chatId: string) {
    const api = useApiClient();
    const store = useStoreChat(workspaceId);
    return useMutation({
        mutationFn: (input: AnswerAgentChatInput) =>
            api.post(`${agentChatPath(workspaceId, chatId)}/answer`, input, AgentChat),
        onSuccess: store,
    });
}

/** `POST …/agent-chats/:chatId/stop`: stops the answer being written. */
export function useStopAgentChat(workspaceId: string, chatId: string) {
    const api = useApiClient();
    const store = useStoreChat(workspaceId);
    return useMutation({
        mutationFn: () => api.post(`${agentChatPath(workspaceId, chatId)}/stop`, {}, AgentChat),
        onSuccess: store,
    });
}

/** `PATCH …/agent-chats/:chatId`: title, pinned memories, spend limit or worker. */
export function useUpdateAgentChat(workspaceId: string, chatId: string) {
    const api = useApiClient();
    const store = useStoreChat(workspaceId);
    return useMutation({
        mutationFn: (input: UpdateAgentChatInput) =>
            api.patch(agentChatPath(workspaceId, chatId), input, AgentChat),
        onSuccess: store,
    });
}

/** `DELETE …/agent-chats/:chatId`. */
export function useDeleteAgentChat(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (chatId: string) => api.delete(agentChatPath(workspaceId, chatId)),
        onSettled: () => queryClient.invalidateQueries({ queryKey: AGENT_CHAT_QUERY_ROOT }),
    });
}
