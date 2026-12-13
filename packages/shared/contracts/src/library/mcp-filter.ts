import { z } from 'zod';
import { McpToolName } from './block-base';

// What an agent attaches of the library's MCP servers: a server by id and its tool filter.
// Apart from mcp-server.schema.ts, which reads block.schema.ts (and through it pipeline
// graphs, which read agents), so that agent.schema.ts can read it without a cycle.

export const McpServerId = z.uuid();
export type McpServerId = z.infer<typeof McpServerId>;

/** How many MCP servers an agent may attach. */
export const MAX_AGENT_MCP_SERVERS = 20;
/** How many tools a server keeps, or an agent's filter lists. */
export const MAX_MCP_SERVER_TOOLS = 300;

/** Which of a server's tools an agent may use: all, only the listed ones, or all but them. */
export const McpToolFilterMode = z.enum(['all', 'only', 'exclude']);
export type McpToolFilterMode = z.infer<typeof McpToolFilterMode>;

/** A server an agent attaches, with its tool filter (`tools` is unused with `all`). */
export const AgentMcpServer = z.object({
    serverId: McpServerId,
    mode: McpToolFilterMode,
    tools: z.array(McpToolName).max(MAX_MCP_SERVER_TOOLS).default([]),
});
export type AgentMcpServer = z.infer<typeof AgentMcpServer>;
