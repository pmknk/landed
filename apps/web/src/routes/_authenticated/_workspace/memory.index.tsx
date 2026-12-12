import { createFileRoute } from '@tanstack/react-router';
import { MemoryPage } from '@landed/web-library';

/** `/memory`: the shown workspace's memories, web-library's `MemoryPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/memory/')({
    component: MemoryRoute,
});

function MemoryRoute() {
    const { workspace } = Route.useRouteContext();
    return <MemoryPage workspaceId={workspace.workspace.id} />;
}
