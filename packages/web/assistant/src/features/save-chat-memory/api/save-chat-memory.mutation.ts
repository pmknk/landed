import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SavedAgentChatMemory, type SaveAgentChatMemoryInput } from '@landed/contracts';
import { MEMORY_QUERY_ROOT } from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { agentChatPath } from '../../../entities/agent-chat';

/** `POST …/agent-chats/:chatId/memories`: "Save as memory" from an answer. */
export function useSaveChatMemory(workspaceId: string, chatId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SaveAgentChatMemoryInput) =>
            api.post(`${agentChatPath(workspaceId, chatId)}/memories`, input, SavedAgentChatMemory),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: MEMORY_QUERY_ROOT }),
    });
}
