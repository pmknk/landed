import { z } from 'zod';
import {
    MAX_BLOCK_DESCRIPTION_LENGTH,
    McpServer,
    McpServerName,
    McpToolName,
    mcpToolNameOf,
    RESERVED_MCP_SERVER,
} from './block.schema';

// MCP servers in the library: a whole MCP server (all its tools) an agent may use, besides the
// single-tool MCP blocks. An Owner or an Admin adds one (it runs a command or reaches a URL on
// workers): its name (`mcp__<name>__<tool>`), what it is for, how it is reached, its env
// variables or headers (values may read worker secrets by name, never a value), and the tools
// it is known to have — listed by "Test connection" (a `listTools` test run on a worker) and
// kept with the time they were listed. An agent attaches servers with a tool filter.
//
//   GET    /api/workspaces/:workspaceId/mcp-servers              → 200 McpServerList
//   POST   /api/workspaces/:workspaceId/mcp-servers              → 201 McpServerItem
//   GET    /api/workspaces/:workspaceId/mcp-servers/:serverId    → 200 McpServerItem
//   PUT    /api/workspaces/:workspaceId/mcp-servers/:serverId    → 200 McpServerItem | 409
//   DELETE /api/workspaces/:workspaceId/mcp-servers/:serverId    → 204
//
// "Test connection" is `POST …/test-runs` with `{kind:'listTools', mcpServerId}`: the API tests
// the stored server and keeps what the worker found (or why it failed) on it.

export {
    AgentMcpServer,
    MAX_AGENT_MCP_SERVERS,
    MAX_MCP_SERVER_TOOLS,
    McpServerId,
    McpToolFilterMode,
} from './mcp-filter';
import {
    AgentMcpServer,
    MAX_MCP_SERVER_TOOLS,
    McpServerId,
    type McpToolFilterMode,
} from './mcp-filter';

/** What a server says about a tool (MCP tool annotations); each one optional. */
export const McpToolAnnotations = z.object({
    title: z.string().max(200).optional(),
    readOnlyHint: z.boolean().optional(),
    destructiveHint: z.boolean().optional(),
    idempotentHint: z.boolean().optional(),
    openWorldHint: z.boolean().optional(),
});
export type McpToolAnnotations = z.infer<typeof McpToolAnnotations>;

/** One tool a server listed, as it is kept on the server: no input schema. */
export const McpServerTool = z.object({
    name: z.string().max(200),
    description: z.string().max(4_000),
    annotations: McpToolAnnotations.nullable().default(null),
});
export type McpServerTool = z.infer<typeof McpServerTool>;

/** A library server's name: an MCP server name that is not Landed's own `landed`. */
export const LibraryMcpServerName = McpServerName.refine((name) => name !== RESERVED_MCP_SERVER, {
    params: { reason: 'reservedName' },
});

/** A ready-made server's id in the template catalog (`mcp-templates.ts`), e.g. `jira`. */
export const McpTemplateId = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z0-9-]*$/);
export type McpTemplateId = z.infer<typeof McpTemplateId>;

/** Everything a person sets on an MCP server. */
export const McpServerSettings = McpServer.extend({
    name: LibraryMcpServerName,
    /** What it is for; people and Ask AI read it. */
    description: z.string().trim().max(MAX_BLOCK_DESCRIPTION_LENGTH).default(''),
    /**
     * Tools the person marks as read-only, for a server that does not say so itself
     * (`readOnlyHint`).
     */
    readOnlyTools: z.array(McpToolName).max(MAX_MCP_SERVER_TOOLS).default([]),
    /** The template it was made from ("From template: Jira"); null for a custom server. */
    templateId: McpTemplateId.nullable().default(null),
});
export type McpServerSettings = z.infer<typeof McpServerSettings>;

/** One MCP server of a workspace. */
export const McpServerItem = McpServerSettings.extend({
    id: McpServerId,
    /** Starts at 1 and goes up by one on every save. */
    version: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    /** The tools its last successful "Test connection" listed; null before one. */
    tools: z.array(McpServerTool).nullable().default(null),
    /** When they were listed; null before. */
    toolsCheckedAt: z.iso.datetime().nullable().default(null),
    /** Why its last "Test connection" failed; null when it worked (or never ran). */
    toolsError: z.string().nullable().default(null),
    /** When it failed. */
    toolsErrorAt: z.iso.datetime().nullable().default(null),
});
export type McpServerItem = z.infer<typeof McpServerItem>;

export const CreateMcpServerInput = McpServerSettings;
export type CreateMcpServerInput = z.infer<typeof CreateMcpServerInput>;

export const UpdateMcpServerInput = McpServerSettings.extend({
    /** The version that was edited. */
    version: z.number().int().positive(),
});
export type UpdateMcpServerInput = z.infer<typeof UpdateMcpServerInput>;

// `McpServerList` (library servers and servers from workers) is in worker-mcp.schema.ts.

/** The server's own name for a tool as `claude` knows it: `mcp__<server>__<tool>`. */
export const mcpServerToolName = (server: string, tool: string): string =>
    mcpToolNameOf(server, tool);

/** What `claude` calls every tool of a server, in `--allowedTools`: `mcp__<server>`. */
export const mcpServerRule = (server: string): string => `mcp__${server}`;

/**
 * Whether a tool reads only: the server says so (`readOnlyHint`), or the person marked it.
 * A tool the server marks destructive is never read-only.
 */
export function isReadOnlyTool(
    tool: Pick<McpServerTool, 'name' | 'annotations'>,
    readOnlyTools: readonly string[],
): boolean {
    if (tool.annotations?.destructiveHint === true && tool.annotations.readOnlyHint !== true) {
        return readOnlyTools.includes(tool.name);
    }
    return tool.annotations?.readOnlyHint === true || readOnlyTools.includes(tool.name);
}

/**
 * Whether a filter lets through only tools that read: an "only" filter whose every tool the
 * server is known to have (it was tested) and that is read-only. A Member may attach a server
 * to a chat only so; "All tools", "All but" or a tool that may change data needs an Owner or
 * an Admin, as attaching servers to agents does.
 */
export function isReadOnlyMcpFilter(
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    server: {
        readonly tools: readonly Pick<McpServerTool, 'name' | 'annotations'>[] | null;
        readonly readOnlyTools: readonly string[];
    },
): boolean {
    if (filter.mode !== 'only' || filter.tools.length === 0 || server.tools === null) return false;
    const known = server.tools;
    return filter.tools.every((name) => {
        const tool = known.find((one) => one.name === name);
        return tool !== undefined && isReadOnlyTool(tool, server.readOnlyTools);
    });
}

/** The tools of a server an agent may use, by name, under a filter; null when not known. */
export function filteredToolNames(
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    known: readonly string[] | null,
): string[] | null {
    if (filter.mode === 'only') return [...filter.tools];
    if (known === null) return null;
    return filter.mode === 'all'
        ? [...known]
        : known.filter((name) => !filter.tools.includes(name));
}

/**
 * How a run lets the agent reach an attached server: `allowed` goes to `--allowedTools`
 * (`mcp__<server>` for every tool, or `mcp__<server>__<tool>` per allowed tool), `denied` to
 * `--disallowedTools` (the excluded tools, which wins over the server-wide rule), and
 * `agentTools` to the agent definition's tool list (the server-wide name and every known
 * allowed tool by its full name). An "only" filter with no tools gives the agent nothing, and
 * the server is left out of the run (`used` false).
 */
export function mcpServerAccess(
    server: string,
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    known: readonly string[] | null,
): { used: boolean; allowed: string[]; denied: string[]; agentTools: string[] } {
    const full = (tool: string) => mcpServerToolName(server, tool);
    if (filter.mode === 'only') {
        const allowed = [...new Set(filter.tools)].map(full);
        return { used: allowed.length > 0, allowed, denied: [], agentTools: allowed };
    }
    const tools = filteredToolNames(filter, known) ?? [];
    const denied = filter.mode === 'exclude' ? [...new Set(filter.tools)].map(full) : [];
    return {
        used: true,
        allowed: [mcpServerRule(server)],
        denied,
        agentTools: [mcpServerRule(server), ...tools.map(full)],
    };
}

/** A short line for an attached server: "all tools", "3 tools", "all but 2". */
export function mcpFilterSummary(
    filter: Pick<AgentMcpServer, 'mode' | 'tools'>,
    known: readonly string[] | null,
): { mode: McpToolFilterMode; count: number | null } {
    const names = filteredToolNames(filter, known);
    return { mode: filter.mode, count: names === null ? null : names.length };
}

/** A library MCP server of a run: its name, the agent's filter and the tools it is known to have. */
export interface RunMcpServerSource {
    readonly server: { readonly name: string };
    readonly filter: Pick<AgentMcpServer, 'mode' | 'tools'>;
    readonly knownTools: readonly string[] | null;
}

/**
 * How a run reaches the agent's library MCP servers, all together: `used` the servers that go
 * into its MCP config (an "only" filter with no tools is left out), `allowed` for
 * `--allowedTools`, `denied` for `--disallowedTools` and `agentTools` for the agent file's tool
 * list (see `mcpServerAccess`).
 */
export function mcpServersAccessOf(servers: readonly RunMcpServerSource[]): {
    used: string[];
    allowed: string[];
    denied: string[];
    agentTools: string[];
} {
    const out = {
        used: [] as string[],
        allowed: [] as string[],
        denied: [] as string[],
        agentTools: [] as string[],
    };
    for (const one of servers) {
        const access = mcpServerAccess(one.server.name, one.filter, one.knownTools);
        if (!access.used) continue;
        out.used.push(one.server.name);
        out.allowed.push(...access.allowed);
        out.denied.push(...access.denied);
        out.agentTools.push(...access.agentTools);
    }
    return out;
}
