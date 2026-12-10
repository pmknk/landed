import { createFileRoute } from '@tanstack/react-router';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/** `/projects/$projectId/settings`: a project's settings, web-projects' `ProjectPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/settings')({
    component: ProjectSettingsRoute,
});

function ProjectSettingsRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    return (
        <ProjectPage
            workspaceId={workspace.workspace.id}
            projectId={projectId}
            section={ProjectSection.Settings}
        />
    );
}
