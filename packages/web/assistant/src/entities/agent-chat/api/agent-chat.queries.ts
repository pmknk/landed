import { queryOptions } from '@tanstack/react-query';
import { AGENT_CHAT_POLL_MS, AgentChat, AgentChatList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the agent chat query keys; every one is keyed under `All`. */
const AgentChatQueryKey = {
    All: 'agent-chat',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every agent chat query key, to invalidate them all at once. */
export const AGENT_CHAT_QUERY_ROOT = [AgentChatQueryKey.All] as const;

/** How often the list refreshes while one of its chats answers, in ms. */
const LIST_POLL_MS = 3_000;
/** How often the list refreshes otherwise (a chat may start waiting), in ms. */
const LIST_IDLE_POLL_MS = 30_000;

/** `/workspaces/:workspaceId/agent-chats`. */
export const agentChatsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/agent-chats`;

/** `/workspaces/:workspaceId/agent-chats/:chatId`. */
export const agentChatPath = (workspaceId: string, chatId: string): string =>
    `${agentChatsPath(workspaceId)}/${encodeURIComponent(chatId)}`;

export const agentChatQueries = {
    /** `GET …/agent-chats`: the person's chats, the last one used first; polled. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...AGENT_CHAT_QUERY_ROOT, AgentChatQueryKey.List, workspaceId],
            queryFn: ({ signal }) =>
                api.get(agentChatsPath(workspaceId), AgentChatList, { signal }),
            refetchInterval: (query) =>
                query.state.data?.chats.some((chat) => chat.status === 'answering')
                    ? LIST_POLL_MS
                    : LIST_IDLE_POLL_MS,
        }),
    /** `GET …/agent-chats/:chatId`: one chat; polled while an answer runs. */
    detail: (api: ApiClient, workspaceId: string, chatId: string) =>
        queryOptions({
            queryKey: [...AGENT_CHAT_QUERY_ROOT, AgentChatQueryKey.Detail, workspaceId, chatId],
            queryFn: ({ signal }) =>
                api.get(agentChatPath(workspaceId, chatId), AgentChat, { signal }),
            refetchInterval: (query) =>
                query.state.data?.status === 'answering' ? AGENT_CHAT_POLL_MS : false,
        }),
};
