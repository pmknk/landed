import type { QueryClient } from '@tanstack/react-query';
import {
    createBrowserHistory,
    createRouter,
    type AnyRoute,
    type RouterHistory,
} from '@tanstack/react-router';
import { watchSessionEnd } from '@landed/web-auth';
import { rootRouteOptions, type ApiClient } from '@landed/web-shell';
import { routeTree as fileRouteTree } from '../routeTree.gen';

export interface AppRouterOptions {
    readonly queryClient: QueryClient;
    /** The app's one API client. */
    readonly apiClient: ApiClient;
    /** The browser's history by default. */
    readonly history?: RouterHistory;
    /** The generated file-route tree by default. */
    readonly routeTree?: AnyRoute;
}

export function createAppRouter({
    queryClient,
    apiClient,
    history = createBrowserHistory(),
    routeTree = fileRouteTree,
}: AppRouterOptions) {
    const router = createRouter({
        // Typed as the file routes, which the app registers below, whatever tree is passed.
        routeTree: routeTree as typeof fileRouteTree,
        history,
        context: { queryClient, apiClient },
        // Every route falls back to the root's views, so no route ever shows a blank screen.
        defaultPendingComponent: rootRouteOptions.pendingComponent,
        defaultErrorComponent: rootRouteOptions.errorComponent,
        defaultNotFoundComponent: rootRouteOptions.notFoundComponent,
    });
    // A request that finds the session ended, wherever it is sent from, leads to sign-in (R21).
    watchSessionEnd(queryClient, router);
    return router;
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
    interface Register {
        router: AppRouter;
    }
}
