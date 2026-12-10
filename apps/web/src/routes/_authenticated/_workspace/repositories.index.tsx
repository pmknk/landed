import { createFileRoute } from '@tanstack/react-router';
import { RepositoriesPage } from '@landed/web-projects';

/** `/repositories`: the shown workspace's repositories, web-projects' `RepositoriesPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/repositories/')({
    component: RepositoriesRoute,
});

function RepositoriesRoute() {
    const { workspace } = Route.useRouteContext();
    return <RepositoriesPage workspaceId={workspace.workspace.id} />;
}
