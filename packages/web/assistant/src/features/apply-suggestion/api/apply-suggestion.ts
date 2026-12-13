import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ChatConversation, type ChatAppliedResult } from '@landed/contracts';
import { ApiError, useApiClient, type ApiClient } from '@landed/web-shell';
import { CHAT_QUERY_ROOT, conversationPath } from '../../../entities/chat';
import { useProposalActions } from '../model/proposal-actions';

const CONFLICT = 409;

const suggestionPath = (workspaceId: string, conversationId: string, suggestionId: string) =>
    `${conversationPath(workspaceId, conversationId)}/suggestions/${encodeURIComponent(suggestionId)}`;

/** How an Apply ended: saved (with the item's new version, when it has one), or why not. */
export type ApplyFailure = 'conflict' | 'notDraft' | 'failed';

/** Why an Apply failed, from the API's answer. */
export function applyFailureOf(error: unknown): ApplyFailure {
    if (!(error instanceof ApiError)) return 'failed';
    if (error.code === 'TicketNotDraft') return 'notDraft';
    return error.status === CONFLICT ? 'conflict' : 'failed';
}

/**
 * Applies a suggestion with the item's normal editing API (`save`, on the version the card
 * showed, so a change made meanwhile answers 409), then marks it applied in the conversation and
 * reads the item again everywhere (`itemKeys`).
 */
export function useApplySuggestion(input: {
    workspaceId: string;
    conversationId: string;
    suggestionId: string;
    itemKeys: readonly QueryKey[];
    save: (api: ApiClient) => Promise<number | null>;
}) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    const actions = useProposalActions();
    return useMutation({
        mutationFn: async () => {
            // In a change set the API applies it, as the person, and keeps what Undo needs.
            if (actions !== null) {
                await actions.apply([input.suggestionId]);
                return null;
            }
            const version = await input.save(api);
            await api.post(
                `${suggestionPath(input.workspaceId, input.conversationId, input.suggestionId)}/applied`,
                {},
                ChatConversation,
            );
            return version;
        },
        onSettled: async () => {
            await Promise.all([
                ...input.itemKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
                queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT }),
            ]);
        },
    });
}

/**
 * Applies a suggestion that makes something (a skill, an agent) or hands a change to an editor:
 * `run` does it with the normal APIs and says what it made, which is kept on the suggestion
 * (`applied` with its result) so the card's done state and later steps of the chain use it.
 */
export function useApplyWithResult(input: {
    workspaceId: string;
    conversationId: string;
    suggestionId: string;
    itemKeys: readonly QueryKey[];
    run: (api: ApiClient) => Promise<ChatAppliedResult>;
}) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            const result = await input.run(api);
            await api.post(
                `${suggestionPath(input.workspaceId, input.conversationId, input.suggestionId)}/applied`,
                { result },
                ChatConversation,
            );
            return result;
        },
        onSettled: async () => {
            await Promise.all([
                ...input.itemKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
                queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT }),
            ]);
        },
    });
}

/** Dismisses a suggestion: its card folds away; nothing else changes. */
export function useDismissSuggestion(input: {
    workspaceId: string;
    conversationId: string;
    suggestionId: string;
}) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () =>
            api.post(
                `${suggestionPath(input.workspaceId, input.conversationId, input.suggestionId)}/dismissed`,
                {},
                ChatConversation,
            ),
        onSettled: () => queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT }),
    });
}
