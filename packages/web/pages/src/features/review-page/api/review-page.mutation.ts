import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PageSummary, type ReviewPageInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PAGE_QUERY_ROOT, pageApiPath } from '../../../entities/page';

/** `POST …/pages/:pageId/review`: an Owner or an Admin approves or rejects a version. */
export function useReviewPage(workspaceId: string, pageId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (review: ReviewPageInput) =>
            api.post(`${pageApiPath(workspaceId, pageId)}/review`, review, PageSummary),
        onSettled: () => queryClient.invalidateQueries({ queryKey: PAGE_QUERY_ROOT }),
    });
}
