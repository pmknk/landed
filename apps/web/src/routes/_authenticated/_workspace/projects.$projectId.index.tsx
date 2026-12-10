import { createFileRoute } from '@tanstack/react-router';
import { ProjectPage, ProjectSection } from '@landed/web-projects';
import { ProjectTickets } from '@landed/web-tickets';

/**
 * `/projects/$projectId`: a project's tickets — web-projects' `ProjectPage` around
 * web-tickets' `ProjectTickets`.
 */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/')({
    component: ProjectTicketsRoute,
});

function ProjectTicketsRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <ProjectPage
            workspaceId={workspaceId}
            projectId={projectId}
            section={ProjectSection.Tickets}
            tickets={<ProjectTickets workspaceId={workspaceId} projectId={projectId} />}
        />
    );
}
