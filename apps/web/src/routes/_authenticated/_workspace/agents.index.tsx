import { createFileRoute } from '@tanstack/react-router';
import { AgentsPage } from '@landed/web-library';

/** `/agents`: the shown workspace's agents, web-library's `AgentsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/agents/')({
    component: AgentsRoute,
});

function AgentsRoute() {
    const { workspace } = Route.useRouteContext();
    return <AgentsPage workspaceId={workspace.workspace.id} />;
}
