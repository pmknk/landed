import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { sessionQueries, SignOutButton, SignOutButtonVariant } from '@landed/web-auth';
import { OnboardingPath, shownWorkspace } from '@landed/web-onboarding';
import { useProjectNavigation } from '@landed/web-projects';
import { useInboxBadge } from '@landed/web-tickets';
import { WorkspaceFrame } from '@landed/web-workspace';

/**
 * The workspace frame around every page of a user with a workspace: `/`, `/projects`,
 * `/agents`, `/skills`, `/blocks`, `/workers` and `/settings` and the pages below them, drawn
 * once. Sign out belongs to web-auth and reaches the frame's account menu through its account
 * slot, as a menu item, web-projects' "Your projects" reaches its navigation as a section, and
 * web-tickets' count of open Inbox items its Inbox link as a badge (ADR 0017). The shown workspace goes
 * into the route context, so every page of the frame reads it from there.
 */
export const Route = createFileRoute('/_authenticated/_workspace')({
    // The frame draws the workspace navigation outside its own <main>.
    staticData: { ownLandmarks: true },
    beforeLoad: async ({ context: { queryClient, apiClient } }) => {
        const session = await queryClient.ensureQueryData(sessionQueries.currentSession(apiClient));
        const workspace = shownWorkspace(session);
        // The session guard has sent a person without a workspace to onboarding already.
        if (!workspace) throw redirect({ href: OnboardingPath.CreateWorkspace, replace: true });
        return { workspace };
    },
    component: WorkspaceLayout,
});

function WorkspaceLayout() {
    const { workspace } = Route.useRouteContext();
    const projects = useProjectNavigation(workspace.workspace.id);
    const inbox = useInboxBadge(workspace.workspace.id);
    return (
        <WorkspaceFrame
            accountActions={<SignOutButton variant={SignOutButtonVariant.MenuItem} />}
            navigationSections={projects ? [projects] : undefined}
            pageBadges={inbox ? { '/inbox': inbox } : undefined}
        >
            <Outlet />
        </WorkspaceFrame>
    );
}
