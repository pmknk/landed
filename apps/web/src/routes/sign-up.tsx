import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { authConfigQueries, landingPath, sessionQueries, SignUpPage } from '@landed/web-auth';

/**
 * "Create your account": a signed-in person has one already and goes on to `/`, as from
 * `/sign-in`. While the deployment takes no new accounts the page says so instead of the form.
 */
export const Route = createFileRoute('/sign-up')({
    // The page draws its header and footer outside its own <main>, as `/sign-in` does.
    staticData: { ownLandmarks: true },
    beforeLoad: async ({ context: { queryClient, apiClient } }) => {
        try {
            await queryClient.ensureQueryData({
                ...sessionQueries.currentSession(apiClient),
                retry: false,
            });
        } catch {
            // No session, or it cannot be checked: the page stays and offers sign-up.
            return;
        }
        throw redirect({ href: landingPath(undefined), replace: true });
    },
    loader: ({ context: { queryClient, apiClient } }) =>
        queryClient.ensureQueryData(authConfigQueries.config(apiClient)),
    component: SignUpRoute,
});

function SignUpRoute() {
    const { apiClient } = Route.useRouteContext();
    const { data: config } = useSuspenseQuery(authConfigQueries.config(apiClient));
    return <SignUpPage signupOpen={config.signup} />;
}
