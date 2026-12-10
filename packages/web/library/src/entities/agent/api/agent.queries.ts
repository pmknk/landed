import { queryOptions } from '@tanstack/react-query';
import { Agent, AgentList } from '@landed/contracts';
import type { ApiClient } from '@landed/web-shell';

/** The segments of the agent query keys; every one is keyed under `All`. */
const AgentQueryKey = {
    All: 'agents',
    List: 'list',
    Detail: 'detail',
} as const;

/** The root of every agent query key, to invalidate them all at once. */
export const AGENT_QUERY_ROOT = [AgentQueryKey.All] as const;

/** `/workspaces/:workspaceId/agents`. */
export const agentsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/agents`;

/** `/workspaces/:workspaceId/agents/:agentId`. */
export const agentPath = (workspaceId: string, agentId: string): string =>
    `${agentsPath(workspaceId)}/${encodeURIComponent(agentId)}`;

export const agentQueries = {
    /** `GET /api/workspaces/:workspaceId/agents`: the workspace's agents, by name. */
    list: (api: ApiClient, workspaceId: string) =>
        queryOptions({
            queryKey: [...AGENT_QUERY_ROOT, AgentQueryKey.List, workspaceId],
            queryFn: ({ signal }) => api.get(agentsPath(workspaceId), AgentList, { signal }),
        }),
    /** `GET /api/workspaces/:workspaceId/agents/:agentId`. */
    detail: (api: ApiClient, workspaceId: string, agentId: string) =>
        queryOptions({
            queryKey: [...AGENT_QUERY_ROOT, AgentQueryKey.Detail, workspaceId, agentId],
            queryFn: ({ signal }) => api.get(agentPath(workspaceId, agentId), Agent, { signal }),
        }),
};
