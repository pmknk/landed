import { useQuery } from '@tanstack/react-query';
import { pageQueries } from '@landed/web-pages';
import { useApiClient } from '@landed/web-shell';

/** How many pages come from a worker, for its page's Pages tab (web-pages → web-workers). */
export function useWorkerPagesCount(workspaceId: string, workerId: string): number {
    const pages = useQuery(pageQueries.list(useApiClient(), workspaceId)).data?.pages ?? [];
    return pages.filter((page) => page.workerId === workerId).length;
}
