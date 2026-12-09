import { createFileRoute } from '@tanstack/react-router';
import { SignOutButton } from '@landed/web-auth';
import { WorkspaceFrame, WorkspaceHomePage } from '@landed/web-onboarding';

/**
 * `/`: the workspace home of a user with a workspace (the session guard sends anyone else to
 * onboarding), in the workspace frame. Sign out belongs to web-auth and reaches the frame's
 * header through its account slot (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/')({
    // The frame draws its header and footer outside its own <main>.
    staticData: { ownLandmarks: true },
    component: WorkspaceHomeRoute,
});

function WorkspaceHomeRoute() {
    return (
        <WorkspaceFrame accountActions={<SignOutButton />}>
            <WorkspaceHomePage />
        </WorkspaceFrame>
    );
}
