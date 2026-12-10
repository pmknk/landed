import { createFileRoute } from '@tanstack/react-router';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/** `/projects/$projectId/pipeline`: a project's pipeline, web-projects' `ProjectPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/pipeline')({
    component: ProjectPipelineRoute,
});

function ProjectPipelineRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    return (
        <ProjectPage
            workspaceId={workspace.workspace.id}
            projectId={projectId}
            section={ProjectSection.Pipeline}
        />
    );
}
