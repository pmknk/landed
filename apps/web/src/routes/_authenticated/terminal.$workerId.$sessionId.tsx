import { createFileRoute, redirect } from '@tanstack/react-router';
import { sessionQueries } from '@landed/web-auth';
import { OnboardingPath, shownWorkspace } from '@landed/web-onboarding';
import { TerminalWindowPage } from '@landed/web-workers';

/**
 * `/terminal/$workerId/$sessionId`: one terminal alone in its own window ("Open in a new window"
 * on the worker page), outside the workspace frame.
 */
export const Route = createFileRoute('/_authenticated/terminal/$workerId/$sessionId')({
    staticData: { ownLandmarks: true },
    beforeLoad: async ({ context: { queryClient, apiClient } }) => {
        const session = await queryClient.ensureQueryData(sessionQueries.currentSession(apiClient));
        const workspace = shownWorkspace(session);
        if (!workspace) throw redirect({ href: OnboardingPath.CreateWorkspace, replace: true });
        return { workspace };
    },
    component: TerminalWindowRoute,
});

function TerminalWindowRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId, sessionId } = Route.useParams();
    return (
        <TerminalWindowPage
            workspaceId={workspace.workspace.id}
            workerId={workerId}
            sessionId={sessionId}
        />
    );
}
