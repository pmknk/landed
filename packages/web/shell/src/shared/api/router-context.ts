// What every route gets from the router: the app's query client and its one API client.
// The app creates the router with this context (apps/web `createAppRouter`); features reach
// the API client through it, so a test passes one on a fake `fetch`.
import type { QueryClient } from '@tanstack/react-query';
import { rootRouteId, useRouteContext } from '@tanstack/react-router';
import type { ApiClient } from './api-client';

/**
 * What every route's loader gets: `context.queryClient.ensureQueryData(...)` with a query
 * whose function calls the API through `context.apiClient`.
 */
export interface RouterContext {
    readonly queryClient: QueryClient;
    readonly apiClient: ApiClient;
}

/** The app's API client, from the root route's context. */
export function useApiClient(): ApiClient {
    const { apiClient } = useRouteContext({ from: rootRouteId }) as RouterContext;
    return apiClient;
}
