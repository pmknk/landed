import { useMutation } from '@tanstack/react-query';
import { WaitHook } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { pipelinePath } from '../../../entities/pipeline';

/** `…/pipeline/wait-hooks`: a Wait block's webhooks. */
const waitHooksPath = (workspaceId: string, projectId: string): string =>
    `${pipelinePath(workspaceId, projectId)}/wait-hooks`;

/**
 * `POST …/pipeline/wait-hooks`: a new webhook for a Wait block, its token and secret. The block
 * keeps the token once the pipeline is saved.
 */
export function useCreateWaitHook(workspaceId: string, projectId: string) {
    const apiClient = useApiClient();
    return useMutation({
        mutationFn: () => apiClient.post(waitHooksPath(workspaceId, projectId), {}, WaitHook),
    });
}

/** `GET …/pipeline/wait-hooks/:token`: a webhook's secret again, when someone asks to see it. */
export function useRevealWaitHook(workspaceId: string, projectId: string) {
    const apiClient = useApiClient();
    return useMutation({
        mutationFn: (token: string) =>
            apiClient.get(
                `${waitHooksPath(workspaceId, projectId)}/${encodeURIComponent(token)}`,
                WaitHook,
            ),
    });
}
