import { createFileRoute } from '@tanstack/react-router';
import { TestsPage } from '@landed/web-library';

/** `/tests`: the shown workspace's tests, web-library's `TestsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/tests/')({
    component: TestsRoute,
});

function TestsRoute() {
    const { workspace } = Route.useRouteContext();
    return <TestsPage workspaceId={workspace.workspace.id} />;
}
