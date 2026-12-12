import { createFileRoute } from '@tanstack/react-router';
import { QuickAgentDialog } from '@landed/web-library';
import { PipelineEditor } from '@landed/web-pipeline';
import { ProjectPage, ProjectSection } from '@landed/web-projects';

/**
 * `/projects/$projectId/pipelines/$pipelineId`: one of a project's pipelines on its map —
 * web-projects' `ProjectPage` around web-pipeline's `PipelineEditor`, whose agent blocks
 * create agents with web-library's `QuickAgentDialog`.
 */
export const Route = createFileRoute(
    '/_authenticated/_workspace/projects/$projectId/pipelines/$pipelineId',
)({
    component: ProjectPipelineRoute,
});

function ProjectPipelineRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId, pipelineId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <ProjectPage
            workspaceId={workspaceId}
            projectId={projectId}
            section={ProjectSection.Pipeline}
            pipeline={
                <PipelineEditor
                    key={pipelineId}
                    workspaceId={workspaceId}
                    projectId={projectId}
                    pipelineId={pipelineId}
                    newAgent={(props) => <QuickAgentDialog workspaceId={workspaceId} {...props} />}
                />
            }
        />
    );
}
