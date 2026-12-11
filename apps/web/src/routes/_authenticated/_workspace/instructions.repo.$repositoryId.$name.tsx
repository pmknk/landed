import { createFileRoute } from '@tanstack/react-router';
import { LiveFileItemPage } from '@landed/web-library';

/**
 * `/instructions/repo/$repositoryId/$name`: a repository's `CLAUDE.md` or rule, read live,
 * web-library's `LiveFileItemPage`.
 */
export const Route = createFileRoute(
    '/_authenticated/_workspace/instructions/repo/$repositoryId/$name',
)({
    component: RepoInstructionRoute,
});

function RepoInstructionRoute() {
    const { workspace } = Route.useRouteContext();
    const { repositoryId, name } = Route.useParams();
    return (
        <LiveFileItemPage
            key={`${repositoryId}/${name}`}
            workspaceId={workspace.workspace.id}
            target={{ kind: 'instruction', location: 'repo', repositoryId, name }}
        />
    );
}
