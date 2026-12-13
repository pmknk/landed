import { z } from 'zod';
import { McpServerId, MAX_MCP_SERVER_TOOLS } from './mcp-filter';
import { McpServerItem, McpServerTool } from './mcp-server.schema';
import { RESERVED_MCP_SERVER } from './block.schema';

// MCP servers "from workers": the servers Claude Code itself is set up with on a worker's
// machine (`claude mcp add`: user scope in `~/.claude.json`, a project's in its
// `projects[<folder>].mcpServers` there, and a repository's `.mcp.json`). The worker reads
// them on start, every 10 minutes and when Landed asks, and tells Landed ONLY each server's
// name, scope and transport, and — after a local `tools/list`, only when Landed asks — its
// tools' names, descriptions and annotations. Commands, arguments, URLs, env values and
// headers never leave the machine: when a run uses such a server, the worker that runs it
// copies the server's definition from its own Claude Code config into the run's MCP config.
// Agents may attach one only after an Owner or an Admin turned it on ("Enable for agents").
//
//   GET  /api/worker-api/mcp-servers/requests          → 200 WorkerMcpRequests
//   POST /api/worker-api/mcp-servers/report            → 204 (WorkerMcpReport)
//   PUT  /api/workspaces/:ws/mcp-servers/from-workers/:serverId/enabled → 200 WorkerMcpServerItem
//   POST /api/workspaces/:ws/mcp-servers/from-workers/:serverId/list-tools → 204
//   POST /api/workspaces/:ws/mcp-servers/from-workers/refresh → 204
//
// The list (`GET …/mcp-servers`) has them as `workerServers`.

/**
 * A worker server's name as Claude Code's config has it, when it can be one of `claude`'s MCP
 * tool prefixes (`mcp__<name>__<tool>`): letters, digits, `_` and `-`; never `landed`.
 */
export const WorkerMcpServerName = z
    .string()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/)
    .refine((name) => name !== RESERVED_MCP_SERVER, { params: { reason: 'reservedName' } });
export type WorkerMcpServerName = z.infer<typeof WorkerMcpServerName>;

/** Where Claude Code has it on the machine: its user scope, or a repository Landed knows. */
export const WorkerMcpScope = z.string().regex(/^(user|repo:[a-z][a-z0-9-]*)$/);
export type WorkerMcpScope = z.infer<typeof WorkerMcpScope>;

/** How Claude Code reaches it, as its config says. */
export const WorkerMcpTransport = z.enum(['stdio', 'http', 'sse', 'other']);
export type WorkerMcpTransport = z.infer<typeof WorkerMcpTransport>;

/** How many servers one worker reports. */
export const MAX_WORKER_MCP_SERVERS = 200;

/** One server a worker found, as it reports it: never its command, URL, env or headers. */
export const WorkerMcpReportedServer = z.object({
    name: WorkerMcpServerName,
    scope: WorkerMcpScope,
    transport: WorkerMcpTransport,
    /** The tools a local `tools/list` found, when Landed asked for them; else null. */
    tools: z.array(McpServerTool).max(MAX_MCP_SERVER_TOOLS).nullable().default(null),
    /** Why that listing failed (plain words, secret values masked); null when it worked. */
    toolsError: z.string().max(2_000).nullable().default(null),
});
export type WorkerMcpReportedServer = z.infer<typeof WorkerMcpReportedServer>;

/** `POST /api/worker-api/mcp-servers/report`: every server the worker's Claude Code has. */
export const WorkerMcpReport = z.object({
    servers: z.array(WorkerMcpReportedServer).max(MAX_WORKER_MCP_SERVERS),
});
export type WorkerMcpReport = z.infer<typeof WorkerMcpReport>;

/**
 * `GET /api/worker-api/mcp-servers/requests`: the repositories Landed knows on this worker
 * (their project scope is read), whether a person asked to read the config again, and the
 * servers whose tools to list.
 */
export const WorkerMcpRequests = z.object({
    repositories: z.array(z.object({ key: z.string(), folder: z.string() })),
    rescan: z.boolean(),
    listTools: z.array(z.string()),
});
export type WorkerMcpRequests = z.infer<typeof WorkerMcpRequests>;

/** A worker that has the server, as the web app shows it: "on mac-studio (user)". */
export const WorkerMcpHost = z.object({
    workerId: z.uuid(),
    workerName: z.string(),
    scope: WorkerMcpScope,
    transport: WorkerMcpTransport,
    /** When that worker last reported it. */
    seenAt: z.iso.datetime(),
});
export type WorkerMcpHost = z.infer<typeof WorkerMcpHost>;

/** A server from workers, by name in the workspace. */
export const WorkerMcpServerItem = z.object({
    id: McpServerId,
    name: z.string(),
    /** Whether an Owner or an Admin turned it on for agents; off until then. */
    enabled: z.boolean(),
    /** Who turned it on (their name), and when; null while it is off. */
    enabledBy: z.string().nullable(),
    enabledAt: z.iso.datetime().nullable(),
    /** The workers that have it now; empty when none reports it any more. */
    hosts: z.array(WorkerMcpHost),
    /** When a worker last reported it. */
    lastSeenAt: z.iso.datetime(),
    /** Its tools, as the last listing on a worker found them; null before one. */
    tools: z.array(McpServerTool).nullable(),
    toolsCheckedAt: z.iso.datetime().nullable(),
    /** Why the last listing failed; null when it worked or never ran. */
    toolsError: z.string().nullable(),
    /** A listing was asked for after the last one: a worker will list its tools shortly. */
    toolsPending: z.boolean(),
    /** No tool is marked read-only by a person: worker servers go by their own annotations. */
    readOnlyTools: z.array(z.string()).default([]),
});
export type WorkerMcpServerItem = z.infer<typeof WorkerMcpServerItem>;

/** `GET …/mcp-servers`: the library's servers, and the servers from workers. */
export const McpServerList = z.object({
    servers: z.array(McpServerItem),
    workerServers: z.array(WorkerMcpServerItem).default([]),
});
export type McpServerList = z.infer<typeof McpServerList>;

/** `PUT …/from-workers/:serverId/enabled`. */
export const SetWorkerMcpServerEnabledInput = z.object({ enabled: z.boolean() });
export type SetWorkerMcpServerEnabledInput = z.infer<typeof SetWorkerMcpServerEnabledInput>;

/** "playwright · on mac-studio (user)", "figma · on mac-studio, build-box". */
export function workerMcpHostsText(
    hosts: readonly Pick<WorkerMcpHost, 'workerName' | 'scope'>[],
): string {
    const byWorker = new Map<string, Set<string>>();
    for (const host of hosts) {
        const scopes = byWorker.get(host.workerName) ?? new Set<string>();
        scopes.add(host.scope);
        byWorker.set(host.workerName, scopes);
    }
    const parts = [...byWorker.keys()];
    const scopes = new Set(hosts.map(({ scope }) => scope));
    if (parts.length === 1 && scopes.size === 1) return `${parts[0]} (${[...scopes][0]})`;
    return parts.join(', ');
}
