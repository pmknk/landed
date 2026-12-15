import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { sessionQueries } from '@landed/web-auth';
import { OnboardingPath, shownWorkspace } from '@landed/web-onboarding';
import { PageContextProvider } from '@landed/web-shell';

/**
 * Conductor's routes (`/conductor/new`, `/conductor/$key`): a view of its own, outside the
 * workspace frame (no sidebar, no Ask AI dock), with the shown workspace in the route context.
 */
export const Route = createFileRoute('/_authenticated/conductor')({
    beforeLoad: async ({ context: { queryClient, apiClient } }) => {
        const session = await queryClient.ensureQueryData(sessionQueries.currentSession(apiClient));
        const workspace = shownWorkspace(session);
        if (!workspace) throw redirect({ href: OnboardingPath.CreateWorkspace, replace: true });
        return { workspace };
    },
    component: () => (
        <PageContextProvider>
            <Outlet />
        </PageContextProvider>
    ),
});
