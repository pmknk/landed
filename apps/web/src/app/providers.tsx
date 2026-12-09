import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { ThemeProvider } from '@landed/design-system';
import { i18n } from '@landed/web-shell';
import { I18nextProvider } from 'react-i18next';
import type { AppRouter } from './router';

export interface AppProvidersProps {
    readonly router: AppRouter;
    readonly queryClient: QueryClient;
}

/** Theme, language, server state and routes, in the order the app needs them. */
export function AppProviders({ router, queryClient }: AppProvidersProps) {
    return (
        <ThemeProvider>
            <I18nextProvider i18n={i18n}>
                <QueryClientProvider client={queryClient}>
                    <RouterProvider router={router} />
                </QueryClientProvider>
            </I18nextProvider>
        </ThemeProvider>
    );
}
