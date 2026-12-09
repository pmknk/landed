import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { AuthErrorCode } from '@landed/contracts';
import {
    authConfigQueries,
    landingPath,
    sessionQueries,
    SignInPage,
    SignInSearch,
} from '@landed/web-auth';

export const Route = createFileRoute('/sign-in')({
    // The page draws its header and footer outside its own <main> (R1).
    staticData: { ownLandmarks: true },
    validateSearch: SignInSearch,
    // A signed-in person is not asked again: they go on to `returnTo`, or to `/` (R8). The
    // check is not tried again: any failure means the page shows, so it shows at once.
    beforeLoad: async ({ context: { queryClient, apiClient }, search }) => {
        try {
            await queryClient.ensureQueryData({
                ...sessionQueries.currentSession(apiClient),
                retry: false,
            });
        } catch {
            // No session, or it cannot be checked: the page stays and offers sign-in.
            return;
        }
        throw redirect({ href: landingPath(search.returnTo), replace: true });
    },
    loader: ({ context: { queryClient, apiClient } }) =>
        queryClient.ensureQueryData(authConfigQueries.config(apiClient)),
    component: SignInRoute,
});

function SignInRoute() {
    const { apiClient } = Route.useRouteContext();
    const { returnTo, error } = Route.useSearch();
    const { data: config } = useSuspenseQuery(authConfigQueries.config(apiClient));
    return (
        <SignInPage
            signupOpen={config.signup}
            returnTo={returnTo}
            sessionEnded={error === AuthErrorCode.enum.SessionExpired}
        />
    );
}
