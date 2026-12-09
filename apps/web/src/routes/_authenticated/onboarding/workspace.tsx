import { createFileRoute } from '@tanstack/react-router';
import { SignOutButton, SignOutButtonVariant } from '@landed/web-auth';
import { CreateWorkspacePage } from '@landed/web-onboarding';

/**
 * `/onboarding/workspace`: the create-workspace screen, behind the session guard. Sign out
 * belongs to web-auth and reaches the page through its footer slot (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/onboarding/workspace')({
    // The page draws its header and footer outside its own <main>.
    staticData: { ownLandmarks: true },
    component: OnboardingRoute,
});

function OnboardingRoute() {
    return (
        <CreateWorkspacePage
            footerActions={<SignOutButton variant={SignOutButtonVariant.Link} />}
        />
    );
}
