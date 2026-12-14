import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
    LONG_POLL_SECONDS,
    mcpTemplateForHost,
    type McpServerTool,
    type WorkerMcpReportedServer,
    type WorkerMcpRequests,
    type WorkerMcpSignIn,
} from '@landed/contracts';
import { installsPackages, listServerTools } from '../jobs/mcp-block';
import { childEnv, killProcessTree, trackPid, untrackPid } from '../shared/child-process';
import type { WorkerApiClient } from '../worker/api-client';
import {
    configFingerprint,
    definitionTexts,
    expandDefinition,
    readClaudeMcpServers,
    type ClaudeMcpServer,
    type KnownRepository,
} from './claude-mcp-config';
import { claudeMcpList, type ClaudeMcpListStatus } from './claude-mcp-list';
import { claudeSignInOf } from './claude-mcp-signin';
import { resolveCommand } from './command-path';
import {
    lastCheckOf,
    rememberCheck,
    runSeenToolsChanged,
    runSeenToolsOf,
    runSeenToolsReported,
} from './worker-mcp-status';

// Tells Landed which MCP servers this machine's Claude Code has (`claude-mcp-config.ts`): on
// start, every 10 minutes, when a config file changes and when a person asks (Refresh on the
// MCP servers page). It keeps a request open at Landed for what it wants (`GET
// …/mcp-servers/requests?waitSeconds=25`), which Landed answers at once when a person asks
// (an older Landed answers at once always; it is then asked every 20 s).
// Each scan asks Claude Code itself first — `claude mcp list` (`claude-mcp-list.ts`) in the
// home folder and in each repository folder with servers of its own: the status `/mcp` shows,
// with Claude Code's stored sign-ins — and then checks each server itself (`checkServer`: start
// or call it, initialize, tools/list) for its tools, and for a status where Claude Code gave
// none. A Re-check does the same for the ones asked for. The report holds names, scopes,
// transports, each status (connected, needs sign-in, failed) with who said it and a short
// reason, the tools a connected server listed (or that a real run saw) and, for a hosted
// server, the library template to use instead. A definition never leaves the machine and is
// never printed; `claude mcp list` output is read in memory for names and statuses only;
// reasons are plain words with every text of the definition masked.

/** How often an older Landed (one that does not hold the request open) is asked. */
const ASK_SECONDS = 20;
/**
 * How often every server is checked again; `LANDED_MCP_SCAN_EVERY_SECONDS` shortens it (soak
 * and smoke runs only).
 */
const REPORT_EVERY_MS = (() => {
    const seconds = Number(process.env['LANDED_MCP_SCAN_EVERY_SECONDS']);
    return Number.isFinite(seconds) && seconds >= 10 ? seconds * 1000 : 10 * 60_000;
})();
/** How long the worker's own check of a stdio server may take (start, initialize, tools/list). */
export const CHECK_TIMEOUT_MS = 90_000;
/** A stdio server started by a package runner (`npx`, `uvx`…, also behind `cmd /c`). */
export const PACKAGE_RUNNER_CHECK_TIMEOUT_MS = 180_000;
/** A remote server (http, sse). */
export const REMOTE_CHECK_TIMEOUT_MS = 30_000;
/** A connected server's tools are listed again on a periodic scan after this long. */
const RELIST_TOOLS_AFTER_MS = 60 * 60_000;
/** How many servers are checked at once. */
const CHECKS_AT_ONCE = 4;

/** What one check found. */
export interface CheckOutcome {
    readonly status: 'connected' | 'needsSignIn' | 'failed';
    /** Who said the status: Claude Code (`claude mcp list`) or the worker's own check. */
    readonly statusSource: 'claudeCode' | 'landed';
    /** Plain words, no text of the definition; null when connected. */
    readonly reason: string | null;
    readonly tools: McpServerTool[] | null;
    readonly signIn: WorkerMcpSignIn | null;
    readonly suggestedTemplate: string | null;
}

/** A string with each of `texts` replaced by `***`. */
const masked = (line: string, texts: readonly string[]): string =>
    texts.reduce((out, text) => out.split(text).join('***'), line);

const strings = (value: unknown): Record<string, string> =>
    typeof value === 'object' && value !== null
        ? Object.fromEntries(
              Object.entries(value).filter(
                  (entry): entry is [string, string] => typeof entry[1] === 'string',
              ),
          )
        : {};

/** The HTTP status an SDK error carries (StreamableHTTPError, SseError), or null. */
function httpStatusOf(error: unknown, message: string): number | null {
    const code =
        typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (typeof code === 'number' && code >= 100 && code < 600) return code;
    const found = /\bHTTP (\d{3})\b|status code \((\d{3})\)|\b(401|403)\b/.exec(message);
    const text = found?.[1] ?? found?.[2] ?? found?.[3];
    return text === undefined ? null : Number(text);
}

/**
 * The library template a hosted server's service has, by its URL host
 * (`mcpTemplateForHost`). `LANDED_MCP_HOST_ALIASES` ("127.0.0.1:4555=mcp.atlassian.com,…")
 * maps a host to another for trying it out against a local stand-in.
 */
export function suggestedTemplateOf(url: URL): string | null {
    const aliases = (process.env['LANDED_MCP_HOST_ALIASES'] ?? '')
        .split(',')
        .map((one) => one.trim().split('='))
        .filter((pair): pair is [string, string] => pair.length === 2);
    const host = aliases.find(([from]) => from === url.host || from === url.hostname)?.[1];
    return mcpTemplateForHost(host ?? url.hostname);
}

/**
 * The worker's own check of a server — starts it (stdio) or calls its URL (http, sse),
 * initializes and lists its tools — and whether it is connected, needs a browser sign-in (a
 * remote server that answers 401/403 or `invalid_token` while its definition has no
 * Authorization header: an OAuth server, whose token only Claude Code holds) or failed, and why
 * in a few plain words. A stdio server gets `CHECK_TIMEOUT_MS`, one started by a package runner
 * (`npx`, `uvx`…, also behind `cmd /c`) `PACKAGE_RUNNER_CHECK_TIMEOUT_MS` (its first start
 * downloads it), a remote one `REMOTE_CHECK_TIMEOUT_MS`; `timeoutMs` overrides them. Its
 * stderr is not read and no text of the definition is reported.
 */
export async function checkServer(
    server: ClaudeMcpServer,
    stop: AbortSignal,
    timeoutMs?: number,
): Promise<CheckOutcome> {
    const definition = expandDefinition(server.definition, process.env);
    const failed = (reason: string, suggestedTemplate: string | null = null): CheckOutcome => ({
        status: 'failed',
        statusSource: 'landed',
        reason: masked(reason, definitionTexts(server.definition)).slice(0, 300),
        tools: null,
        signIn: null,
        suggestedTemplate,
    });
    let transport: Transport;
    let suggestedTemplate: string | null = null;
    let hasAuthorization = false;
    // `uvx …`/`npx …` download the server's packages on a first start (a minute or two), and
    // resolving one on Windows alone often takes 20–60 s.
    let budgetMs = timeoutMs ?? REMOTE_CHECK_TIMEOUT_MS;
    try {
        if (server.transport === 'stdio') {
            const env = Object.fromEntries(
                Object.entries(childEnv(strings(definition['env']))).filter(
                    (entry): entry is [string, string] => typeof entry[1] === 'string',
                ),
            );
            const command = String(definition['command'] ?? '');
            const cwd = server.folder ?? homedir();
            // Windows: `npx`, `uvx`… are .cmd shims found through PATHEXT (cross-spawn, which
            // the SDK uses, starts them through cmd.exe).
            const found = resolveCommand(command, {
                platform: process.platform,
                env,
                cwd,
                isFile: (path) => {
                    try {
                        return statSync(path).isFile();
                    } catch {
                        return false;
                    }
                },
            });
            if (found === null) return failed('Command not found on this worker.');
            const args = Array.isArray(definition['args'])
                ? definition['args'].filter((one): one is string => typeof one === 'string')
                : [];
            budgetMs =
                timeoutMs ??
                (installsPackages(command, args)
                    ? PACKAGE_RUNNER_CHECK_TIMEOUT_MS
                    : CHECK_TIMEOUT_MS);
            // Its stderr is not read: it may print what the definition holds.
            transport = new StdioClientTransport({ command, args, env, cwd, stderr: 'ignore' });
        } else if (server.transport === 'http' || server.transport === 'sse') {
            const url = new URL(String(definition['url'] ?? ''));
            suggestedTemplate = suggestedTemplateOf(url);
            const headers = strings(definition['headers']);
            hasAuthorization = Object.keys(headers).some(
                (one) => one.toLowerCase() === 'authorization',
            );
            const requestInit = { headers };
            transport =
                server.transport === 'http'
                    ? new StreamableHTTPClientTransport(url, { requestInit })
                    : new SSEClientTransport(url, { requestInit });
        } else {
            return failed('Uses a transport Landed cannot check.');
        }
    } catch (error) {
        return failed(
            server.transport === 'stdio'
                ? `Could not start: ${error instanceof Error ? error.message : String(error)}`
                : 'Its URL is not valid.',
        );
    }
    const timeout = AbortSignal.timeout(budgetMs);
    const signal = AbortSignal.any([stop, timeout]);
    const client = new Client({ name: 'landed-worker', version: '1.0.0' });
    // A stdio server's process and everything it started (`cmd /c npx …` → node on Windows)
    // is ended as a tree when the check ends: closing the SDK's transport only ends the first.
    const pidOf = (): number | null =>
        transport instanceof StdioClientTransport ? transport.pid : null;
    const endTree = async () => {
        const pid = pidOf();
        untrackPid(pid);
        if (pid !== null) await killProcessTree(pid, 500);
    };
    // The tree first, while its root is there to find it by; then the connection.
    const onAbort = () => void endTree().finally(() => void client.close().catch(() => undefined));
    signal.addEventListener('abort', onAbort, { once: true });
    try {
        await client.connect(transport, { signal });
        trackPid(pidOf());
        const tools = await listServerTools(client, signal);
        return {
            status: 'connected',
            statusSource: 'landed',
            reason: null,
            tools: tools.slice(0, 300).map(({ name, description, annotations }) => ({
                name: name.slice(0, 200),
                description: description.slice(0, 4_000),
                annotations,
            })),
            signIn: null,
            suggestedTemplate,
        };
    } catch (error) {
        if (timeout.aborted)
            return failed(`No answer within ${Math.round(budgetMs / 1000)} s.`, suggestedTemplate);
        const message = error instanceof Error ? error.message : String(error);
        const code =
            typeof error === 'object' && error !== null && 'code' in error
                ? String(error.code)
                : '';
        if (server.transport === 'stdio') {
            if (code === 'ENOENT' || /ENOENT/.test(message)) {
                return failed('Command not found on this worker.');
            }
            if (code === 'EACCES') return failed('The worker may not run its command.');
            if (/Connection closed/i.test(message)) {
                return failed('It exited before it answered.');
            }
            return failed(`It failed: ${message}`);
        }
        const status = httpStatusOf(error, message);
        const auth =
            status === 401 || status === 403 || /invalid_token|unauthori[sz]ed/i.test(message);
        if (auth && !hasAuthorization) {
            return {
                status: 'needsSignIn',
                statusSource: 'landed',
                reason: 'It asks for a browser sign-in (OAuth).',
                tools: null,
                signIn: await claudeSignInOf(server.name, server.definition).catch(
                    (): WorkerMcpSignIn => 'unknown',
                ),
                suggestedTemplate,
            };
        }
        if (auth)
            return failed(
                `It refused the credentials in its headers (HTTP ${status ?? 401}).`,
                suggestedTemplate,
            );
        if (status !== null) return failed(`It answered HTTP ${status}.`, suggestedTemplate);
        if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed/i.test(message)) {
            return failed('It could not be reached.', suggestedTemplate);
        }
        return failed(`It failed: ${message}`, suggestedTemplate);
    } finally {
        signal.removeEventListener('abort', onAbort);
        await endTree();
        await client.close().catch(() => undefined);
    }
}

/**
 * A server's outcome from what Claude Code says (`claude mcp list`) and the worker's own check
 * (`own`; null when it was not checked this time). Claude Code's word wins for the status: it
 * uses its own stored sign-ins and its own way of starting servers, as the runs do. The own
 * check gives the tools, a reason for a failure, and the status when Claude Code gave none
 * (not run, a folder not trusted, a `.mcp.json` server not approved, a line not understood).
 */
export function mergeOutcome(
    claude: ClaudeMcpListStatus | undefined,
    own: CheckOutcome | null,
    previousTools: readonly McpServerTool[] | null = null,
): CheckOutcome | null {
    const template = own?.suggestedTemplate ?? null;
    switch (claude) {
        case 'connected':
            return {
                status: 'connected',
                statusSource: 'claudeCode',
                reason: null,
                tools:
                    own?.status === 'connected'
                        ? own.tools
                        : own === null && previousTools !== null
                          ? [...previousTools]
                          : null,
                // It answered the own check with a sign-in request: it signs in through Claude
                // Code, which has a working sign-in for it.
                signIn: own?.status === 'needsSignIn' ? 'signedIn' : null,
                suggestedTemplate: template,
            };
        case 'needsSignIn':
            return {
                status: 'needsSignIn',
                statusSource: 'claudeCode',
                reason: 'Claude Code says it needs authentication.',
                tools: null,
                signIn: own?.status === 'needsSignIn' ? own.signIn : null,
                suggestedTemplate: template,
            };
        case 'failed':
            return {
                status: 'failed',
                statusSource: 'claudeCode',
                reason:
                    own?.status === 'failed' && own.reason !== null
                        ? `Claude Code could not connect to it (Landed's own check: ${own.reason.replace(/\.$/, '')}).`.slice(
                              0,
                              300,
                          )
                        : 'Claude Code could not connect to it.',
                tools: own?.status === 'connected' ? own.tools : null,
                signIn: null,
                suggestedTemplate: template,
            };
        default:
            return own;
    }
}

/** Keeps Landed's list of this machine's Claude Code MCP servers up to date. */
export class WorkerMcpSync {
    private lastReport = 0;
    private lastFingerprint = '';
    private running = false;
    private lastError = '';
    private claudeListWorked: boolean | null = null;
    /** Whether Landed holds the request open; false after an answer without `LONG_POLL_HEADER`. */
    private held = true;

    constructor(
        private readonly api: WorkerApiClient,
        private readonly stop: AbortSignal,
    ) {}

    start(): void {
        void this.loop();
    }

    /** Asks and acts until the worker stops; waits only when Landed did not hold the request. */
    private async loop(): Promise<void> {
        while (!this.stop.aborted) {
            const held = await this.tick();
            if (!held && !this.stop.aborted) await this.pause(ASK_SECONDS * 1000);
        }
    }

    /** Waits `ms`, or less when the worker stops; leaves no timer behind. */
    private pause(ms: number): Promise<void> {
        if (this.stop.aborted) return Promise.resolve();
        return new Promise((resolve) => {
            const done = () => {
                clearTimeout(timer);
                this.stop.removeEventListener('abort', done);
                resolve();
            };
            const timer = setTimeout(done, ms);
            this.stop.addEventListener('abort', done, { once: true });
        });
    }

    /** One round; resolves whether Landed held the request open (and may be asked at once). */
    private async tick(): Promise<boolean> {
        if (this.stop.aborted || this.running) return false;
        this.running = true;
        let held = false;
        try {
            const answer = await this.api.mcpRequestsHeld(
                this.stop,
                this.held ? LONG_POLL_SECONDS : 0,
            );
            held = answer.held;
            this.held = answer.held;
            const wanted = answer.requests;
            const fingerprint = await configFingerprint(wanted.repositories);
            const due =
                Date.now() - this.lastReport >= REPORT_EVERY_MS ||
                fingerprint !== this.lastFingerprint ||
                wanted.rescan ||
                wanted.listTools.length > 0;
            // A run saw a server's tools: tell Landed, without checking anything again.
            if (due) await this.report(wanted, true);
            else if (runSeenToolsChanged()) await this.report(wanted, false);
            this.lastFingerprint = fingerprint;
            this.lastError = '';
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!this.stop.aborted && message !== this.lastError) {
                console.error(`! MCP servers: ${message}`);
                this.lastError = message;
            }
        } finally {
            this.running = false;
        }
        return held;
    }

    /**
     * What Claude Code says of `servers`: `claude mcp list` in the home folder (user scope) and
     * in each repository folder that has servers of its own (Claude Code reads a project's
     * servers there; a user server not checked in an untrusted home folder is taken from a
     * repository folder's run, unless a server of that repository has its name).
     */
    private async claudeStatuses(
        servers: readonly ClaudeMcpServer[],
        repositories: readonly KnownRepository[],
    ): Promise<Map<ClaudeMcpServer, ClaudeMcpListStatus>> {
        const out = new Map<ClaudeMcpServer, ClaudeMcpListStatus>();
        if (servers.length === 0) return out;
        const users = servers.filter(({ scope }) => scope === 'user');
        const resolved = (status: ClaudeMcpListStatus | undefined) =>
            status === 'connected' || status === 'needsSignIn' || status === 'failed';
        let answered = false;
        if (users.length > 0) {
            const found = await claudeMcpList(
                null,
                users.map(({ name }) => name),
                this.stop,
            );
            answered ||= found !== null;
            for (const server of users) {
                const status = found?.get(server.name);
                if (status !== undefined) out.set(server, status);
            }
        }
        for (const repository of repositories) {
            if (this.stop.aborted) break;
            const scope = `repo:${repository.key}`;
            const own = servers.filter((server) => server.scope === scope);
            const ownNames = new Set(own.map(({ name }) => name));
            const userGaps = users.filter(
                (server) => !resolved(out.get(server)) && !ownNames.has(server.name),
            );
            if (own.length === 0 && userGaps.length === 0) continue;
            const found = await claudeMcpList(
                repository.folder,
                [...own, ...userGaps].map(({ name }) => name),
                this.stop,
            );
            answered ||= found !== null;
            for (const server of [...own, ...userGaps]) {
                const status = found?.get(server.name);
                if (status !== undefined && (resolved(status) || !out.has(server))) {
                    out.set(server, status);
                }
            }
        }
        if (this.claudeListWorked !== answered) {
            console.log(
                answered
                    ? 'MCP servers: status from Claude Code (`claude mcp list`)'
                    : "! MCP servers: `claude mcp list` gave no answer here — using Landed's own check",
            );
            this.claudeListWorked = answered;
        }
        return out;
    }

    private async report(wanted: WorkerMcpRequests, check: boolean): Promise<void> {
        const repositories: KnownRepository[] = wanted.repositories;
        const found = await readClaudeMcpServers(repositories);
        // One entry per name and scope (a local server shadows the project's of that name).
        const byKey = new Map<string, ClaudeMcpServer>();
        for (const one of found) {
            const key = `${one.name}|${one.scope}`;
            const had = byKey.get(key);
            if (had === undefined || (had.source === 'project' && one.source === 'local')) {
                byKey.set(key, one);
            }
        }
        // Every server is checked on a scan; when Landed only asked for some (Re-check), those.
        const onlySome = wanted.listTools.length > 0 && !wanted.rescan && this.lastReport !== 0;
        const asked = wanted.rescan || wanted.listTools.length > 0;
        const toCheck = check
            ? [...byKey.values()].filter(
                  (server) => !onlySome || wanted.listTools.includes(server.name),
              )
            : [];
        const claude = await this.claudeStatuses(toCheck, repositories);
        const outcomes = new Map<ClaudeMcpServer, CheckOutcome>();
        const queue = [...toCheck];
        await Promise.all(
            Array.from({ length: Math.min(CHECKS_AT_ONCE, queue.length) }, async () => {
                for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
                    if (this.stop.aborted) return;
                    const said = claude.get(next);
                    const before = lastCheckOf(next.name, next.scope);
                    // Connected per Claude Code with tools listed lately: a periodic scan keeps
                    // them instead of starting the server again.
                    const keepTools =
                        said === 'connected' &&
                        !asked &&
                        before?.tools !== null &&
                        before?.tools !== undefined &&
                        Date.now() - before.checkedAt.getTime() < RELIST_TOOLS_AFTER_MS;
                    const own = keepTools ? null : await checkServer(next, this.stop);
                    const outcome = mergeOutcome(said, own, before?.tools ?? null);
                    if (outcome === null) continue;
                    outcomes.set(next, outcome);
                    rememberCheck(next.name, next.scope, {
                        ...outcome,
                        checkedAt:
                            keepTools && before !== undefined ? before.checkedAt : new Date(),
                    });
                    const by = outcome.statusSource === 'claudeCode' ? ' (Claude Code)' : '';
                    console.log(
                        outcome.status === 'connected'
                            ? `✓ MCP server ${next.name} (${next.scope}): connected${by}, ${outcome.tools === null ? 'tools not listed' : `${outcome.tools.length} tools`}`
                            : `! MCP server ${next.name} (${next.scope}): ${outcome.status === 'needsSignIn' ? 'needs sign-in' : 'failed'}${by} — ${outcome.reason ?? ''}`,
                    );
                }
            }),
        );
        const servers: WorkerMcpReportedServer[] = [...byKey.values()].map((server) => {
            const outcome = outcomes.get(server);
            const seen = runSeenToolsOf(server.name);
            return {
                name: server.name,
                scope: server.scope,
                transport: server.transport,
                tools: outcome?.tools ?? null,
                toolsError:
                    outcome === undefined || outcome.status === 'connected' ? null : outcome.reason,
                status: outcome?.status ?? null,
                statusReason: outcome?.reason ?? null,
                signIn: outcome?.signIn ?? null,
                statusSource: outcome?.statusSource ?? null,
                suggestedTemplate: outcome?.suggestedTemplate ?? null,
                runTools: seen === undefined ? null : [...seen.tools],
                runToolsAt: seen?.at.toISOString() ?? null,
            };
        });
        await this.api.reportMcp({ servers: servers.slice(0, 200) }, this.stop);
        runSeenToolsReported();
        if (this.lastReport === 0) {
            const names = [...new Set(servers.map(({ name }) => name))];
            console.log(
                names.length === 0
                    ? 'MCP servers in Claude Code here: none'
                    : `MCP servers in Claude Code here: ${names.join(', ')} (names only go to Landed)`,
            );
        }
        if (check) this.lastReport = Date.now();
    }
}
