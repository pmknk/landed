import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { CurrentSession } from '@landed/contracts';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { AUTH_QUERY_ROOT, AuthQueryKey } from '../../../shared/api/auth-query-key';

export const sessionQueries = {
    /**
     * `GET /api/auth/session`: who is signed in, or a 401. It goes stale at once, so returning
     * to the tab checks again whether the session is still alive (R21).
     */
    currentSession: (api: ApiClient) =>
        queryOptions({
            queryKey: [...AUTH_QUERY_ROOT, AuthQueryKey.CurrentSession],
            queryFn: ({ signal }) => api.get('/auth/session', CurrentSession, { signal }),
        }),
};

/** The session the route has loaded (`_authenticated`); suspends until it is there. */
export function useCurrentSession() {
    return useSuspenseQuery(sessionQueries.currentSession(useApiClient()));
}
