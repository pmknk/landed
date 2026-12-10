import { createFileRoute } from '@tanstack/react-router';
import { FlowsPage } from '@landed/web-library';
import { useProjectsUsing } from '@landed/web-pipeline';

/**
 * `/flows`: the shown workspace's flows, web-library's `FlowsPage`, each with the projects whose
 * main maps use it (web-pipeline's uses).
 */
export const Route = createFileRoute('/_authenticated/_workspace/flows/')({
    component: FlowsRoute,
});

function FlowsRoute() {
    const { workspace } = Route.useRouteContext();
    const workspaceId = workspace.workspace.id;
    const projectsUsing = useProjectsUsing(workspaceId);
    return <FlowsPage workspaceId={workspaceId} projectsUsing={projectsUsing} />;
}
