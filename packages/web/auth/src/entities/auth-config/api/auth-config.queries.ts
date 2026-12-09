import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { useApiClient, type ApiClient } from '@landed/web-shell';
import { AUTH_QUERY_ROOT, AuthQueryKey } from '../../../shared/api/auth-query-key';
import { authConfig } from './auth-config';

export const authConfigQueries = {
    /**
     * Whether sign-up is open (`{ signup }`). The deployment's config does not change while
     * the page is open, so it never goes stale.
     */
    config: (api: ApiClient) =>
        queryOptions({
            queryKey: [...AUTH_QUERY_ROOT, AuthQueryKey.Config],
            queryFn: ({ signal }) => authConfig(api, { signal }),
            staleTime: Infinity,
        }),
};

/** The deployment's auth config, as the route has loaded it. */
export function useAuthConfig() {
    return useSuspenseQuery(authConfigQueries.config(useApiClient()));
}
