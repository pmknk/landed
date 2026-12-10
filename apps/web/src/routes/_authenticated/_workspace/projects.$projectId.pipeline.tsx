import { createFileRoute } from '@tanstack/react-router';
import { PipelineEditor } from '@landed/web-pipeline';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/**
 * `/projects/$projectId/pipeline`: a project's pipeline — web-projects' `ProjectPage` around
 * web-pipeline's `PipelineEditor`.
 */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/pipeline')({
    component: ProjectPipelineRoute,
});

function ProjectPipelineRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <ProjectPage
            workspaceId={workspaceId}
            projectId={projectId}
            section={ProjectSection.Pipeline}
            pipeline={<PipelineEditor workspaceId={workspaceId} projectId={projectId} />}
        />
    );
}
