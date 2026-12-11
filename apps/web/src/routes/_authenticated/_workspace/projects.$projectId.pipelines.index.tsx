import { createFileRoute } from '@tanstack/react-router';
import { PipelinesPage } from '@landed/web-pipeline';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/**
 * `/projects/$projectId/pipelines`: a project's pipelines — web-projects' `ProjectPage` around
 * web-pipeline's `PipelinesPage`.
 */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/pipelines/')({
    component: ProjectPipelinesRoute,
});

function ProjectPipelinesRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <ProjectPage
            workspaceId={workspaceId}
            projectId={projectId}
            section={ProjectSection.Pipeline}
            pipeline={<PipelinesPage workspaceId={workspaceId} projectId={projectId} />}
        />
    );
}
