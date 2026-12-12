import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PageSummary, type PagePlacements } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { PAGE_QUERY_ROOT, pageApiPath } from '../../../entities/page';

/** `PUT …/pages/:pageId/placements`: where the page shows; the pages are read again. */
export function useUpdatePlacements(workspaceId: string, pageId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (placements: PagePlacements) =>
            api.put(`${pageApiPath(workspaceId, pageId)}/placements`, placements, PageSummary),
        onSettled: () => queryClient.invalidateQueries({ queryKey: PAGE_QUERY_ROOT }),
    });
}
