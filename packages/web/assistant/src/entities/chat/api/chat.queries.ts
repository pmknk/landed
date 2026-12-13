import { queryOptions } from '@tanstack/react-query';
import {
    ChatConversation,
    ChatConversationList,
    ChatPersonalSettings,
    ChatSettings,
} from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the chat query keys; every one is keyed under `All`. */
const ChatQueryKey = {
    All: 'chat',
    List: 'list',
    Detail: 'detail',
    Settings: 'settings',
    MySettings: 'mySettings',
} as const;

/** The root of every chat query key, to invalidate them all at once. */
export const CHAT_QUERY_ROOT = [ChatQueryKey.All] as const;

/** `/workspaces/:workspaceId/chat`. */
export const chatPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/chat`;

/** `/workspaces/:workspaceId/chat/conversations/:conversationId`. */
export const conversationPath = (workspaceId: string, conversationId: string): string =>
    `${chatPath(workspaceId)}/conversations/${encodeURIComponent(conversationId)}`;

export const chatQueries = {
    /** `GET …/chat/conversations`: the person's own conversations, the last one used first. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...CHAT_QUERY_ROOT, ChatQueryKey.List, workspaceId],
            queryFn: ({ signal }) =>
                api.get(`${chatPath(workspaceId)}/conversations`, ChatConversationList, {
                    signal,
                }),
        }),
    /** `GET …/chat/conversations/:id`: one conversation; polled while an answer runs. */
    detail: (api: ApiClient, workspaceId: string, conversationId: string) =>
        queryOptions({
            queryKey: [...CHAT_QUERY_ROOT, ChatQueryKey.Detail, workspaceId, conversationId],
            queryFn: ({ signal }) =>
                api.get(conversationPath(workspaceId, conversationId), ChatConversation, {
                    signal,
                }),
        }),
    /** `GET …/chat/settings`: what one message may take. */
    settings: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...CHAT_QUERY_ROOT, ChatQueryKey.Settings, workspaceId],
            queryFn: ({ signal }) =>
                api.get(`${chatPath(workspaceId)}/settings`, ChatSettings, { signal }),
        }),
    /** `GET …/chat/my-settings`: the person's own Ask AI settings (auto-apply). */
    mySettings: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...CHAT_QUERY_ROOT, ChatQueryKey.MySettings, workspaceId],
            queryFn: ({ signal }) =>
                api.get(`${chatPath(workspaceId)}/my-settings`, ChatPersonalSettings, { signal }),
        }),
};
