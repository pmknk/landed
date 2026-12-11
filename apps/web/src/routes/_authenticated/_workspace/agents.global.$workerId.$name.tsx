import { createFileRoute } from '@tanstack/react-router';
import { LiveFileItemPage } from '@landed/web-library';

/** `/agents/global/$workerId/$name`: a machine's agent file, read live, web-library's `LiveFileItemPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/agents/global/$workerId/$name')({
    component: GlobalAgentRoute,
});

function GlobalAgentRoute() {
    const { workspace } = Route.useRouteContext();
    const { workerId, name } = Route.useParams();
    return (
        <LiveFileItemPage
            key={`${workerId}/${name}`}
            workspaceId={workspace.workspace.id}
            target={{ kind: 'agent', location: 'global', workerId, name }}
        />
    );
}
