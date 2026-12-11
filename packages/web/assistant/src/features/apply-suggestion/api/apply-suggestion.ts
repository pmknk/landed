import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ChatConversation } from '@landed/contracts';
import { ApiError, useApiClient, type ApiClient } from '@landed/web-shell';
import { CHAT_QUERY_ROOT, conversationPath } from '../../../entities/chat';

const CONFLICT = 409;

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
    return useMutation({
        mutationFn: async () => {
            const version = await input.save(api);
            await api.post(
                `${conversationPath(input.workspaceId, input.conversationId)}/suggestions/${encodeURIComponent(input.suggestionId)}/applied`,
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
