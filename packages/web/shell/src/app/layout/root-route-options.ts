// The root route's views: the shell around every page, and what it shows while a route
// loads, when one fails and for a path no route matches. The app's root file route and the
// tests' code routes are both made from these, so both render the same shell.
import { RootErrorBoundary } from './RootErrorBoundary';
import { RootLayout } from './RootLayout';
import { RootNotFound } from './RootNotFound';
import { RootPending } from './RootPending';

export const rootRouteOptions = {
    component: RootLayout,
    pendingComponent: RootPending,
    errorComponent: RootErrorBoundary,
    notFoundComponent: RootNotFound,
};
