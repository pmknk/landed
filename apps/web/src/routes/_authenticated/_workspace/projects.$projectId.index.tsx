import { createFileRoute } from '@tanstack/react-router';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/** `/projects/$projectId`: a project's tickets, web-projects' `ProjectPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/')({
    component: ProjectTicketsRoute,
});

function ProjectTicketsRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    return (
        <ProjectPage
            workspaceId={workspace.workspace.id}
            projectId={projectId}
            section={ProjectSection.Tickets}
        />
    );
}
