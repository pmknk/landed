import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { useAskAiDock, useChatsBadge } from '@landed/web-assistant';
import {
    sessionQueries,
    SignOutButton,
    SignOutButtonVariant,
    useCurrentSession,
} from '@landed/web-auth';
import { OnboardingPath, shownWorkspace } from '@landed/web-onboarding';
import { usePageNavigation } from '@landed/web-pages';
import { useQuery } from '@tanstack/react-query';
import { projectQueries, repositoryQueries, useProjectNavigation } from '@landed/web-projects';
import { PageContextProvider, useApiClient, type NavigationSection } from '@landed/web-shell';
import { useInboxBadge } from '@landed/web-tickets';
import { useWorkerNavigation, workerQueries } from '@landed/web-workers';
import { WorkspaceFrame } from '@landed/web-workspace';

/**
 * The workspace frame around every page of a user with a workspace: `/`, `/projects`,
 * `/agents`, `/skills`, `/blocks`, `/workers` and `/settings` and the pages below them, drawn
 * once. Sign out belongs to web-auth and reaches the frame's account menu through its account
 * slot, as a menu item, web-projects' "Your projects" reaches its navigation as a section, and
 * web-tickets' count of open Inbox items its Inbox link as a badge, web-assistant's count of
 * chats waiting for their person its Chats link (ADR 0017). The shown workspace goes
 * into the route context, so every page of the frame reads it from there. web-assistant's "Ask AI"
 * docks in the frame, and reads the shown page's context, which domain pages register with the
 * shell's page context.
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
    const workspaceId = workspace.workspace.id;
    const { data: session } = useCurrentSession();
    const pages = usePageNavigation(workspaceId);
    const projects = useProjectNavigation(workspaceId, pages.projectPages);
    const workers = useWorkerNavigation({
        workspaceId,
        currentUserId: session.user.id,
        pagesOf: pages.workerPages,
        pagesPath: pages.workerPagesPath,
        pagesCountOf: pages.workerPagesCount,
    });
    const menuCounts = useMenuCounts(workspaceId);
    const inbox = useInboxBadge(workspaceId);
    const chats = useChatsBadge(workspaceId);
    const askAi = useAskAiDock(workspaceId, workspace.role);
    return (
        <PageContextProvider>
            <WorkspaceFrame
                accountActions={<SignOutButton variant={SignOutButtonVariant.MenuItem} />}
                navigationSections={[workers, projects, pages.workspaceSection].filter(
                    (section): section is NavigationSection => section !== undefined,
                )}
                menuCounts={menuCounts}
                pageBadges={{
                    ...(inbox ? { '/inbox': inbox } : {}),
                    ...(chats ? { '/chats': chats } : {}),
                }}
                dock={askAi}
            >
                <Outlet />
            </WorkspaceFrame>
        </PageContextProvider>
    );
}

/** How many projects, repositories and workers there are, for the workspace menu. */
function useMenuCounts(workspaceId: string) {
    const api = useApiClient();
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects.length;
    const repositories = useQuery(repositoryQueries.list(api, workspaceId)).data?.repositories
        .length;
    const workers = useQuery(workerQueries.list(api, workspaceId)).data?.workers.length;
    return {
        ...(projects === undefined ? {} : { '/projects': projects }),
        ...(repositories === undefined ? {} : { '/repositories': repositories }),
        ...(workers === undefined ? {} : { '/workers': workers }),
    } as const;
}
