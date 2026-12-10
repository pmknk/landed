import { createFileRoute } from '@tanstack/react-router';
import { ProjectsPage } from '@landed/web-projects';

/** `/projects`: the workspace's projects, web-projects' `ProjectsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/projects/')({
    component: ProjectsRoute,
});

function ProjectsRoute() {
    const { workspace } = Route.useRouteContext();
    return <ProjectsPage workspaceId={workspace.workspace.id} />;
}
