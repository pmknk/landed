import { createFileRoute } from '@tanstack/react-router';
import { InstructionsPage } from '@landed/web-library';

/** `/instructions`: the shown workspace's instructions, web-library's `InstructionsPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/instructions/')({
    component: InstructionsRoute,
});

function InstructionsRoute() {
    const { workspace } = Route.useRouteContext();
    return <InstructionsPage workspaceId={workspace.workspace.id} />;
}
