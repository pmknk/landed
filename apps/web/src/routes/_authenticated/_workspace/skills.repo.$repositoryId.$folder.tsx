import { createFileRoute } from '@tanstack/react-router';
import { LiveSkillPage } from '@landed/web-library';

/** `/skills/repo/$repositoryId/$folder`: a Repo skill, read live, web-library's `LiveSkillPage`. */
export const Route = createFileRoute(
    '/_authenticated/_workspace/skills/repo/$repositoryId/$folder',
)({
    component: RepoSkillRoute,
});

function RepoSkillRoute() {
    const { workspace } = Route.useRouteContext();
    const { repositoryId, folder } = Route.useParams();
    return (
        <LiveSkillPage
            key={`${repositoryId}/${folder}`}
            workspaceId={workspace.workspace.id}
            target={{ location: 'repo', repositoryId, folder }}
        />
    );
}
