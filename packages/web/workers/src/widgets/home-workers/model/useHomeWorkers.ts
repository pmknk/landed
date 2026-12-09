import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '../../../entities/worker';

/** How often the home reads the workers again, so a worker going on or off line shows. */
export const HOME_REFRESH_MS = 10_000;

/** The workspace's workers as the home shows them, read every 10 s; both blocks share it. */
export function useHomeWorkers(workspaceId: string) {
    return useQuery({
        ...workerQueries.list(useApiClient(), workspaceId),
        refetchInterval: HOME_REFRESH_MS,
    });
}
