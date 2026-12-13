import { createFileRoute } from '@tanstack/react-router';
import { McpServerEditorPage } from '@landed/web-library';

/** `/mcp-servers/$serverId`: one MCP server's page, web-library's `McpServerEditorPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/mcp-servers/$serverId')({
    component: McpServerEditorRoute,
});

function McpServerEditorRoute() {
    const { workspace } = Route.useRouteContext();
    const { serverId } = Route.useParams();
    return (
        <McpServerEditorPage
            key={serverId}
            workspaceId={workspace.workspace.id}
            serverId={serverId}
        />
    );
}
