import { useQuery } from '@tanstack/react-query';
import { useApiClient, type PageBadge } from '@landed/web-shell';
import { conductorQueries } from '../api/conductor.queries';

/** The Conductor link's badge: sessions waiting for a person or running; none while none are. */
export function useConductorBadge(workspaceId: string): PageBadge | undefined {
    const api = useApiClient();
    const { data } = useQuery(conductorQueries.list(api, workspaceId));
    const count = (data?.waiting ?? 0) + (data?.active ?? 0);
    if (count === 0) return undefined;
    const waiting = data?.waiting ?? 0;
    return {
        count,
        label:
            waiting > 0
                ? `${waiting} Conductor session${waiting === 1 ? '' : 's'} waiting for you`
                : `${count} running`,
    };
}
