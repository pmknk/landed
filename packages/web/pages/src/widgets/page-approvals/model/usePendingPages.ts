import { useQuery } from '@tanstack/react-query';
import { Role, type PageSummary } from '@landed/contracts';
import { useShownWorkspace } from '@landed/web-onboarding';
import { useApiClient } from '@landed/web-shell';
import { pageQueries } from '../../../entities/page';

/**
 * The pages with a version waiting for an Owner's or an Admin's approval; empty for anyone
 * else, who cannot approve. Undefined while they are read.
 */
export function usePendingPages(workspaceId: string): readonly PageSummary[] | undefined {
    const api = useApiClient();
    const { role } = useShownWorkspace();
    const admin = role === Role.enum.Owner || role === Role.enum.Admin;
    const pages = useQuery({
        ...pageQueries.list(api, workspaceId),
        enabled: admin,
        refetchInterval: 30_000,
    }).data?.pages;
    if (!admin) return [];
    return pages?.filter(({ status }) => status === 'pending');
}
