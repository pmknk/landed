import { createFileRoute } from '@tanstack/react-router';
import { LiveFileItemPage } from '@landed/web-library';

/**
 * `/instructions/global/$workerId/$name`: a machine's `~/.claude/CLAUDE.md`, read live,
 * web-library's `LiveFileItemPage`.
 */
export const Route = createFileRoute(
    '/_authenticated/_workspace/instructions/global/$workerId/$name',
)({
    component: GlobalInstructionRoute,
});

function GlobalInstructionRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId, name } = Route.useParams();
    return (
        <LiveFileItemPage
            key={`${workerId}/${name}`}
            workspaceId={workspace.workspace.id}
            target={{ kind: 'instruction', location: 'global', workerId, name }}
        />
    );
}
