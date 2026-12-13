import { useQuery } from '@tanstack/react-query';

import { useShownWorkspace } from '@landed/web-onboarding';
import { useApiClient } from '@landed/web-shell';
import { useMemo } from 'react';
import { mcpServerQueries } from '../api/mcp-server.queries';
import { attachableServersOf, type AttachableMcpServer } from './attachable';

/**
 * The shown workspace's MCP servers (the library's and those from workers), for pages that show an agent's attached servers by name
 * (the map's agent blocks, a run's step); empty while they load, or when `enabled` is false.
 */
export function useWorkspaceMcpServers(enabled = true): readonly AttachableMcpServer[] {
    const api = useApiClient();
    const { id } = useShownWorkspace();
    const servers = useQuery({
        ...mcpServerQueries.list(api, id ?? ''),
        enabled: enabled && id !== undefined,
        staleTime: 30_000,
    });
    return useMemo(() => attachableServersOf(servers.data), [servers.data]);
}
