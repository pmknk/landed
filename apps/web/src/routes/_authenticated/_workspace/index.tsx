import { createFileRoute } from '@tanstack/react-router';
import { HomeProjects } from '@landed/web-projects';
import { HomeWorkers, NoWorkerConnected } from '@landed/web-workers';
import { WorkspaceHomePage } from '@landed/web-workspace';

/**
 * `/`: the workspace home of a user with a workspace (the session guard sends anyone else to
 * onboarding), in the workspace frame. web-workspace draws it; the workers on it are
 * web-workers': "No worker connected" with "Connect a worker" while none is online, and the
 * "Workers" panel; the "Projects" panel is web-projects' (ADR 0017).
 */
export const Route = createFileRoute('/_authenticated/_workspace/')({
    component: WorkspaceHomeRoute,
});

function WorkspaceHomeRoute() {
    const { workspace } = Route.useRouteContext();
    const workspaceId = workspace.workspace.id;
    return (
        <WorkspaceHomePage
            workerNotice={<NoWorkerConnected workspaceId={workspaceId} />}
            workers={<HomeWorkers workspaceId={workspaceId} />}
            projects={<HomeProjects workspaceId={workspaceId} />}
        />
    );
}
