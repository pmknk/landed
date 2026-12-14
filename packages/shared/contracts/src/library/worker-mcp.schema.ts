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
//   DELETE /api/workspaces/:ws/mcp-servers/from-workers/:serverId → 204 (Forget: no worker has it)
//   POST /api/workspaces/:ws/mcp-servers/from-workers/forget-gone → 200 ForgetWorkerMcpServersResult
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

/**
 * Whether the worker could really use a server, from its last check (on every scan and on
 * "Re-check"): `connected`, `needsSignIn` (Claude Code there says it needs authentication: a
 * person runs `claude` → /mcp on that machine), `failed` (with a short reason), `unchecked`
 * (no check yet). The worker asks Claude Code itself (`claude mcp list`, see
 * `WorkerMcpStatusSource`) and falls back to its own check. Only a check's outcome is
 * reported: never a URL, a command or a header.
 */
export const WorkerMcpStatus = z.enum(['connected', 'needsSignIn', 'failed', 'unchecked']);
export type WorkerMcpStatus = z.infer<typeof WorkerMcpStatus>;

/**
 * Who said the status: `claudeCode` — `claude mcp list` on that machine, the same check
 * Claude Code's own `/mcp` makes, with its stored sign-ins; `landed` — the worker's own check
 * (start it or call it, initialize, list its tools), when Claude Code gave no answer for it.
 */
export const WorkerMcpStatusSource = z.enum(['claudeCode', 'landed']);
export type WorkerMcpStatusSource = z.infer<typeof WorkerMcpStatusSource>;

/** A server no worker reports any more is forgotten after this many days (when unused). */
export const WORKER_MCP_FORGET_AFTER_DAYS = 7;

/**
 * For a server that signs in through the browser (OAuth): whether Claude Code on that machine
 * has a stored sign-in for it (`signedIn`; read from its credential file — only that an entry is there and
 * when it expires, never a value), had one that expired (`expired`), has none (`notSignedIn`)
 * or cannot be told (`unknown`: macOS keeps them in the keychain, which is not read).
 */
export const WorkerMcpSignIn = z.enum(['signedIn', 'expired', 'notSignedIn', 'unknown']);
export type WorkerMcpSignIn = z.infer<typeof WorkerMcpSignIn>;

/** The longest reason a check reports. */
export const MAX_WORKER_MCP_REASON_LENGTH = 300;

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
    /** The outcome of this report's check; null when it was not checked this time. */
    status: WorkerMcpStatus.nullable().default(null),
    /** A short reason for `failed` and `needsSignIn` (plain words, no definition text). */
    statusReason: z.string().max(MAX_WORKER_MCP_REASON_LENGTH).nullable().default(null),
    /**
     * A server that signs in through the browser (OAuth): whether Claude Code there has a
     * sign-in stored for it; null for any other server.
     */
    signIn: WorkerMcpSignIn.nullable().default(null),
    /** Who said `status`; null when it was not checked this time. */
    statusSource: WorkerMcpStatusSource.nullable().default(null),
    /**
     * The server's tools as a real run on this worker saw them (`system/init` of `claude -p`:
     * `mcp__<server>__<tool>`), names only, for a server whose tools the worker cannot list
     * itself (one that signs in through Claude Code); null when no run saw it since the last
     * report.
     */
    runTools: z.array(z.string().max(200)).max(MAX_MCP_SERVER_TOOLS).nullable().default(null),
    /** When that run saw them. */
    runToolsAt: z.iso.datetime().nullable().default(null),
    /**
     * A ready-made library template that reaches the same service with an API token (`jira`
     * for mcp.atlassian.com…), worked out on the worker from the URL's host, which never
     * leaves it; null when none matches.
     */
    suggestedTemplate: z
        .string()
        .max(40)
        .regex(/^[a-z][a-z0-9-]*$/)
        .nullable()
        .default(null),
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
    /** Its last check there; `unchecked` before one. */
    status: WorkerMcpStatus.default('unchecked'),
    statusReason: z.string().nullable().default(null),
    signIn: WorkerMcpSignIn.nullable().default(null),
    /** Who said `status` there; null before a check. */
    statusSource: WorkerMcpStatusSource.nullable().default(null),
    /** How many tools it listed there (`connected`); null otherwise. */
    toolCount: z.number().int().min(0).nullable().default(null),
    /**
     * The tools THIS worker's definition listed at its last successful check: workers may have
     * different versions of a server of one name. Null before one.
     */
    tools: z.array(McpServerTool).nullable().default(null),
    /** The tools the last run on that worker saw (names only); null when none did. */
    runTools: z.array(z.string()).nullable().default(null),
    runToolsAt: z.iso.datetime().nullable().default(null),
    /** When it was checked there; null before. */
    checkedAt: z.iso.datetime().nullable().default(null),
    /** A Re-check (or a refresh) was asked for after that check: one comes shortly. */
    checking: z.boolean().default(false),
    /** A library template to use instead (see `WorkerMcpReportedServer`); null when none. */
    suggestedTemplate: z.string().nullable().default(null),
});
export type WorkerMcpHost = z.infer<typeof WorkerMcpHost>;

/**
 * A server's status over its workers, for one chip: `connected` when it is on every worker that
 * has it (else the first host's other status), `checking` while a check is due and none is
 * known, `gone` when no worker has it any more.
 */
export type WorkerMcpOverallStatus = WorkerMcpStatus | 'checking' | 'gone';

export function workerMcpOverallStatus(
    hosts: readonly Pick<WorkerMcpHost, 'status' | 'checking'>[],
): WorkerMcpOverallStatus {
    if (hosts.length === 0) return 'gone';
    const known = hosts.filter(({ status }) => status !== 'unchecked');
    if (known.length === 0) return 'checking';
    const notConnected = known.find(({ status }) => status !== 'connected');
    return notConnected?.status ?? 'connected';
}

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
    /** Its tools on any worker (each worker's own list is on its host); null before one. */
    tools: z.array(McpServerTool).nullable(),
    toolsCheckedAt: z.iso.datetime().nullable(),
    /** Why the last listing failed; null when it worked or never ran. */
    toolsError: z.string().nullable(),
    /** A check (Re-check) was asked for after the last one: a worker checks it shortly. */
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

/** Whether no worker reports the server any more: it is listed apart, and never offered. */
export const isWorkerMcpServerGone = (server: Pick<WorkerMcpServerItem, 'hosts'>): boolean =>
    server.hosts.length === 0;

/** `POST …/from-workers/forget-gone`: how many were forgotten, and how many agents still use. */
export const ForgetWorkerMcpServersResult = z.object({
    forgotten: z.number().int().min(0),
    keptInUse: z.number().int().min(0),
});
export type ForgetWorkerMcpServersResult = z.infer<typeof ForgetWorkerMcpServersResult>;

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

/**
 * The library template that reaches a hosted (browser sign-in) server's service with an API
 * token instead, by the server's URL host. Worked out on the worker: the URL never leaves it.
 */
export const MCP_TEMPLATE_BY_HOST: Readonly<Record<string, string>> = {
    'mcp.atlassian.com': 'jira',
    'mcp.linear.app': 'linear',
    'api.githubcopilot.com': 'github',
    'mcp.notion.com': 'notion',
    'mcp.slack.com': 'slack',
    'mcp.figma.com': 'figma',
};

/** The template for a server URL's host (`MCP_TEMPLATE_BY_HOST`), or null. */
export function mcpTemplateForHost(host: string): string | null {
    const wanted = host.toLowerCase().replace(/\.$/, '');
    for (const [known, template] of Object.entries(MCP_TEMPLATE_BY_HOST)) {
        if (wanted === known || wanted.endsWith(`.${known}`)) return template;
    }
    return null;
}

/**
 * The tools an "only these tools" filter names that a worker's own last listing does not have,
 * per worker that listed them: such a worker's runs cannot use them.
 */
export function workerMissingTools(
    filter: { readonly mode: string; readonly tools: readonly string[] },
    hosts: readonly Pick<WorkerMcpHost, 'workerName' | 'tools'>[],
): { workerName: string; missing: string[] }[] {
    if (filter.mode !== 'only') return [];
    const out: { workerName: string; missing: string[] }[] = [];
    for (const host of hosts) {
        if (host.tools === null) continue;
        const has = new Set(host.tools.map(({ name }) => name));
        const missing = filter.tools.filter((tool) => !has.has(tool));
        if (missing.length > 0 && !out.some(({ workerName }) => workerName === host.workerName)) {
            out.push({ workerName: host.workerName, missing });
        }
    }
    return out;
}
