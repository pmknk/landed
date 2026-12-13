import { queryOptions } from '@tanstack/react-query';
import { McpServerItem, McpServerList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the MCP server query keys; every one is keyed under `All`. */
const McpServerQueryKey = {
    All: 'mcpServers',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every MCP server query key, to invalidate them all at once. */
export const MCP_SERVER_QUERY_ROOT = [McpServerQueryKey.All] as const;

/** `/workspaces/:workspaceId/mcp-servers`. */
export const mcpServersPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/mcp-servers`;

/** `/workspaces/:workspaceId/mcp-servers/:serverId`. */
export const mcpServerPath = (workspaceId: string, serverId: string): string =>
    `${mcpServersPath(workspaceId)}/${encodeURIComponent(serverId)}`;

export const mcpServerQueries = {
    /** `GET /api/workspaces/:workspaceId/mcp-servers`: the workspace's servers, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...MCP_SERVER_QUERY_ROOT, McpServerQueryKey.List, workspaceId],
            queryFn: ({ signal }) =>
                api.get(mcpServersPath(workspaceId), McpServerList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/mcp-servers/:serverId`. */
    detail: (api: ApiClient, workspaceId: string, serverId: string) =>
        queryOptions({
            queryKey: [...MCP_SERVER_QUERY_ROOT, McpServerQueryKey.Detail, workspaceId, serverId],
            queryFn: ({ signal }) =>
                api.get(mcpServerPath(workspaceId, serverId), McpServerItem, { signal }),
        }),
};
