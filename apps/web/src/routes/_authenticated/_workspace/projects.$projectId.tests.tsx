import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { TestsPage } from '@landed/web-library';
import { ProjectPage, ProjectSection, projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';

/**
 * `/projects/$projectId/tests`: the tests a project sees (those naming it, and those shared by
 * every project) on its page, web-library's `TestsPage` in web-projects' `ProjectPage`.
 */
export const Route = createFileRoute('/_authenticated/_workspace/projects/$projectId/tests')({
    component: ProjectTestsRoute,
});

function ProjectTestsRoute() {
    const { workspace } = Route.useRouteContext();
    const { projectId } = Route.useParams();
    const api = useApiClient();
    const workspaceId = workspace.workspace.id;
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));
    return (
        <ProjectPage
            workspaceId={workspaceId}
            projectId={projectId}
            section={ProjectSection.Tests}
            tests={
                project.data && (
                    <TestsPage
                        workspaceId={workspaceId}
                        project={{
                            id: project.data.id,
                            key: project.data.key,
                            name: project.data.name,
                        }}
                    />
                )
            }
        />
    );
}
