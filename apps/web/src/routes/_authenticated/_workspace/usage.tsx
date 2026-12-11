import { createFileRoute } from '@tanstack/react-router';
import { UsagePage } from '@landed/web-usage';

/** `/usage`: what Claude has spent on the shown workspace's workers, web-usage's `UsagePage`. */
export const Route = createFileRoute('/_authenticated/_workspace/usage')({
    component: UsageRoute,
});

function UsageRoute() {
    const { workspace } = Route.useRouteContext();
    return <UsagePage workspaceId={workspace.workspace.id} />;
}
