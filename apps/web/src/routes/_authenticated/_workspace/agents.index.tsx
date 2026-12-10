import { createFileRoute } from '@tanstack/react-router';
import { AgentsPage } from '@landed/web-library';
import { usePipelineUseCounts } from '@landed/web-pipeline';

/**
 * `/agents`: the shown workspace's agents, web-library's `AgentsPage`, each with how many
 * pipeline steps run it (web-pipeline's counts).
 */
export const Route = createFileRoute('/_authenticated/_workspace/agents/')({
    component: AgentsRoute,
});

function AgentsRoute() {
    const { workspace } = Route.useRouteContext();
    const workspaceId = workspace.workspace.id;
    const counts = usePipelineUseCounts(workspaceId);
    return <AgentsPage workspaceId={workspaceId} stepCountOf={counts.stepsOfAgent} />;
}
