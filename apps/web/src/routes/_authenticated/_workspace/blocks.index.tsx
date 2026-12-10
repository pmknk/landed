import { createFileRoute } from '@tanstack/react-router';
import { BlocksPage } from '@landed/web-library';
import { usePipelineUseCounts } from '@landed/web-pipeline';

/**
 * `/blocks`: the shown workspace's blocks, web-library's `BlocksPage`, each with how many
 * projects' pipelines use it (web-pipeline's counts).
 */
export const Route = createFileRoute('/_authenticated/_workspace/blocks/')({
    component: BlocksRoute,
});

function BlocksRoute() {
    const { workspace } = Route.useRouteContext();
    const workspaceId = workspace.workspace.id;
    const counts = usePipelineUseCounts(workspaceId);
    return <BlocksPage workspaceId={workspaceId} pipelineCountOf={counts.pipelinesOfBlock} />;
}
