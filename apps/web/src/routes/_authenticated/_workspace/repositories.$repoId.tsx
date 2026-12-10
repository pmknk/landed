import { createFileRoute } from '@tanstack/react-router';
import { RepositoryPage } from '@landed/web-projects';

/** `/repositories/$repoId`: one repository's page, web-projects' `RepositoryPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/repositories/$repoId')({
    component: RepositoryRoute,
});

function RepositoryRoute() {
    const { workspace } = Route.useRouteContext();
    const { repoId } = Route.useParams();
    return <RepositoryPage workspaceId={workspace.workspace.id} repositoryId={repoId} />;
}
