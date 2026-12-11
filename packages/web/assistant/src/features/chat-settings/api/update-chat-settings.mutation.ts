import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChatSettings } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { chatPath, chatQueries } from '../../../entities/chat';

/** `PUT …/chat/settings`: what one message may take (Owner, Admin). */
export function useUpdateChatSettings(workspaceId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (settings: ChatSettings) =>
            api.put(`${chatPath(workspaceId)}/settings`, settings, ChatSettings),
        onSuccess: (saved) => {
            queryClient.setQueryData(chatQueries.settings(api, workspaceId).queryKey, saved);
        },
    });
}
