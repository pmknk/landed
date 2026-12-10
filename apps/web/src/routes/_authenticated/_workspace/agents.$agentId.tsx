import { createFileRoute } from '@tanstack/react-router';
import { AgentEditorPage } from '@landed/web-library';
import { PipelineUsedIn } from '@landed/web-pipeline';

/**
 * `/agents/$agentId`: one agent's editor, web-library's `AgentEditorPage`, with web-pipeline's
 * "Used in": the pipeline steps that run it.
 */
export const Route = createFileRoute('/_authenticated/_workspace/agents/$agentId')({
    component: AgentEditorRoute,
});

function AgentEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { agentId } = Route.useParams();
    const workspaceId = workspace.workspace.id;
    return (
        <AgentEditorPage
            workspaceId={workspaceId}
            agentId={agentId}
            usedIn={<PipelineUsedIn workspaceId={workspaceId} item="agent" itemId={agentId} />}
        />
    );
}
