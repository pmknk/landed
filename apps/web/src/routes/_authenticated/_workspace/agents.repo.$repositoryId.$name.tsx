import { createFileRoute } from '@tanstack/react-router';
import { LiveFileItemPage } from '@landed/web-library';

/** `/agents/repo/$repositoryId/$name`: a repository's agent file, read live, web-library's `LiveFileItemPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/agents/repo/$repositoryId/$name')({
    component: RepoAgentRoute,
});

function RepoAgentRoute() {
    const { workspace } = Route.useRouteContext();
    const { repositoryId, name } = Route.useParams();
    return (
        <LiveFileItemPage
            key={`${repositoryId}/${name}`}
            workspaceId={workspace.workspace.id}
            target={{ kind: 'agent', location: 'repo', repositoryId, name }}
        />
    );
}
