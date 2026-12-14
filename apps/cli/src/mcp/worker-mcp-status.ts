import type { McpServerTool, WorkerMcpSignIn, WorkerMcpStatusSource } from '@landed/contracts';

// The last check of each Claude Code MCP server on THIS worker (`worker-mcp-sync.ts`), kept
// in memory for the runs: a run that uses a server that did not connect here says so in its
// log and in the agent's prompt, and uses this worker's own tool list. Also the tools real runs
// saw (`system/init` of `claude -p`), for servers the worker cannot list itself (one that signs
// in through Claude Code): they go to Landed with the next report.

export interface WorkerMcpCheck {
    readonly status: 'connected' | 'needsSignIn' | 'failed';
    readonly reason: string | null;
    readonly signIn: WorkerMcpSignIn | null;
    /** Who said the status: Claude Code itself (`claude mcp list`) or the worker's own check. */
    readonly statusSource: WorkerMcpStatusSource;
    readonly tools: readonly McpServerTool[] | null;
    readonly checkedAt: Date;
}

/** At most this many servers are remembered (a worker has a handful; the oldest goes first). */
const MAX_REMEMBERED = 500;

/** Sets `key` as the newest entry of `map`, dropping the oldest beyond `MAX_REMEMBERED`. */
function remember<T>(map: Map<string, T>, key: string, value: T): void {
    map.delete(key);
    map.set(key, value);
    while (map.size > MAX_REMEMBERED) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
    }
}

const checks = new Map<string, WorkerMcpCheck>();

export function rememberCheck(name: string, scope: string, check: WorkerMcpCheck): void {
    remember(checks, `${name}|${scope}`, check);
}

/** The last check of a server in a scope here; undefined before one. */
export function lastCheckOf(name: string, scope: string): WorkerMcpCheck | undefined {
    return checks.get(`${name}|${scope}`);
}

/** "needs a sign-in in Claude Code", "failed: command not found on this worker." */
export function checkProblemText(check: WorkerMcpCheck): string {
    if (check.status === 'needsSignIn') {
        return check.statusSource === 'claudeCode'
            ? 'Claude Code here says it needs authentication (run `claude` → /mcp on this machine)'
            : 'needs browser sign-in';
    }
    const reason = (check.reason ?? 'it did not start').replace(/\.$/, '');
    if (/^Claude\b/.test(reason)) return `failed: ${reason}`;
    return `failed: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
}

/** The tools a run saw for a server, by name: names only, and when. */
export interface RunSeenTools {
    readonly tools: readonly string[];
    readonly at: Date;
}

const seenInRuns = new Map<string, RunSeenTools>();
/** Servers whose run-seen tools changed since the last report. */
const seenChanged = new Set<string>();

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads a run's `system/init` message: for each MCP server Claude Code connected
 * (`mcp_servers[].status` `connected`), the tools it offers (`tools`: `mcp__<server>__<tool>`).
 * Kept until the next report says so to Landed. Landed's own `landed` server is left out.
 */
export function rememberRunInit(message: Record<string, unknown>, now = new Date()): void {
    const servers = Array.isArray(message['mcp_servers']) ? message['mcp_servers'] : [];
    const tools = Array.isArray(message['tools'])
        ? message['tools'].filter((one): one is string => typeof one === 'string')
        : [];
    for (const server of servers) {
        if (!isRecord(server) || server['status'] !== 'connected') continue;
        const name = server['name'];
        if (typeof name !== 'string' || name === '' || name === 'landed') continue;
        const prefix = `mcp__${name}__`;
        const own = [
            ...new Set(
                tools
                    .filter((tool) => tool.startsWith(prefix))
                    .map((tool) => tool.slice(prefix.length)),
            ),
        ]
            .filter((tool) => tool !== '' && tool.length <= 200)
            .sort();
        if (own.length === 0) continue;
        const had = seenInRuns.get(name);
        if (had === undefined || had.tools.join('\n') !== own.join('\n')) seenChanged.add(name);
        remember(seenInRuns, name, { tools: own, at: now });
    }
}

/** The tools runs here saw for a server; undefined before one. */
export function runSeenToolsOf(name: string): RunSeenTools | undefined {
    return seenInRuns.get(name);
}

/** Whether a run saw tools that Landed has not been told of yet. */
export function runSeenToolsChanged(): boolean {
    return seenChanged.size > 0;
}

/** The report told Landed: nothing new until the next run sees something else. */
export function runSeenToolsReported(): void {
    seenChanged.clear();
}
