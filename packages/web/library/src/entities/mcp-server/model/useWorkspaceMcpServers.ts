import { useQuery } from '@tanstack/react-query';
import type { McpServerItem } from '@landed/contracts';
import { useShownWorkspace } from '@landed/web-onboarding';
import { useApiClient } from '@landed/web-shell';
import { mcpServerQueries } from '../api/mcp-server.queries';

const NONE: readonly McpServerItem[] = [];

/**
 * The shown workspace's MCP servers, for pages that show an agent's attached servers by name
 * (the map's agent blocks, a run's step); empty while they load, or when `enabled` is false.
 */
export function useWorkspaceMcpServers(enabled = true): readonly McpServerItem[] {
    const api = useApiClient();
    const { id } = useShownWorkspace();
    const servers = useQuery({
        ...mcpServerQueries.list(api, id ?? ''),
        enabled: enabled && id !== undefined,
        staleTime: 30_000,
    });
    return servers.data?.servers ?? NONE;
}
