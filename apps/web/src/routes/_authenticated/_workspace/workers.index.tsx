import { createFileRoute } from '@tanstack/react-router';
import { WorkersPage } from '@landed/web-workers';

/** `/workers`: the shown workspace's workers, web-workers' `WorkersPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/workers/')({
    component: WorkersRoute,
});

function WorkersRoute() {
    const { workspace } = Route.useRouteContext();
    return <WorkersPage workspaceId={workspace.workspace.id} />;
}
