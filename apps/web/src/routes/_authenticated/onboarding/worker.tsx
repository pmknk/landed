import { createFileRoute } from '@tanstack/react-router';
import { SignOutButton, SignOutButtonVariant } from '@landed/web-auth';
import { ConnectWorkerPage } from '@landed/web-onboarding';

/**
 * `/onboarding/worker`: connect a worker, the step after creating a workspace, behind the
 * session guard (which lets only a person with a workspace in, and never sends anyone here).
 * Sign out belongs to web-auth and reaches the page through its footer slot (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/onboarding/worker')({
    // The page draws its header and footer outside its own <main>.
    staticData: { ownLandmarks: true },
    component: ConnectWorkerRoute,
});

function ConnectWorkerRoute() {
    return (
        <ConnectWorkerPage footerActions={<SignOutButton variant={SignOutButtonVariant.Link} />} />
    );
}
