import { createFileRoute } from '@tanstack/react-router';
import { AgentEditorPage } from '@landed/web-library';

/** `/agents/$agentId`: one agent's editor, web-library's `AgentEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/agents/$agentId')({
    component: AgentEditorRoute,
});

function AgentEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { agentId } = Route.useParams();
    return <AgentEditorPage workspaceId={workspace.workspace.id} agentId={agentId} />;
}
