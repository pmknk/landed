import { createFileRoute } from '@tanstack/react-router';
import { BlocksPage } from '@landed/web-library';

/** `/blocks`: the shown workspace's blocks, web-library's `BlocksPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/blocks/')({
    component: BlocksRoute,
});

function BlocksRoute() {
    const { workspace } = Route.useRouteContext();
    return <BlocksPage workspaceId={workspace.workspace.id} />;
}
