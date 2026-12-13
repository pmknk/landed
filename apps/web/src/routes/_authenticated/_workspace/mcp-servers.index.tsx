import { createFileRoute } from '@tanstack/react-router';
import { McpServersPage } from '@landed/web-library';

/** `/mcp-servers`: the shown workspace's MCP servers, web-library's `McpServersPage`. */
export const Route = createFileRoute('/_authenticated/_workspace/mcp-servers/')({
    component: McpServersRoute,
});

function McpServersRoute() {
    const { workspace } = Route.useRouteContext();
    return <McpServersPage workspaceId={workspace.workspace.id} />;
}
