import { createFileRoute, redirect } from '@tanstack/react-router';
import type { CurrentSession } from '@landed/contracts';
import { sessionQueries } from '@landed/web-auth';
import { onboardingRedirect } from '@landed/web-onboarding';
import { orSignIn } from '../app/or-sign-in';

/**
 * Every page but `/sign-in` and `/sign-up` needs a session (R8). Without one the person is
 * sent to sign in, with the page asked for as `returnTo`; any other failure shows the error
 * view. With one, onboarding decides: a person without a workspace is sent to create one; a
 * person with one may open the connect-a-worker step, and is sent from every other page under
 * `/onboarding` to the workspace home.
 */
export const Route = createFileRoute('/_authenticated')({
    beforeLoad: async ({ context: { queryClient, apiClient }, location }) => {
        const session: CurrentSession = await orSignIn(
            queryClient.ensureQueryData(sessionQueries.currentSession(apiClient)),
            location,
        );
        const target = onboardingRedirect(session, location.pathname);
        if (target) throw redirect({ href: target, replace: true });
    },
});
