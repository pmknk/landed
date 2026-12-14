import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
    mcpTemplateForHost,
    type McpServerTool,
    type WorkerMcpReportedServer,
    type WorkerMcpRequests,
    type WorkerMcpSignIn,
} from '@landed/contracts';
import { FIRST_START_BUDGET, installsPackages, listServerTools } from '../jobs/mcp-block';
import { childEnv } from '../shared/child-process';
import type { WorkerApiClient } from '../worker/api-client';
import {
    configFingerprint,
    definitionTexts,
    expandDefinition,
    readClaudeMcpServers,
    type ClaudeMcpServer,
    type KnownRepository,
} from './claude-mcp-config';
import { claudeSignInOf } from './claude-mcp-signin';
import { resolveCommand } from './command-path';
import { rememberCheck } from './worker-mcp-status';

// Tells Landed which MCP servers this machine's Claude Code has (`claude-mcp-config.ts`): on
// start, every 10 minutes, when a config file changes and when a person asks (Refresh on the
// MCP servers page). Every 20 s it asks Landed what it wants (`GET …/mcp-servers/requests`).
// Each scan checks every server (`checkServer`: start or call it, initialize, tools/list, 20 s
// at most); a Re-check, the ones asked for. The report holds names, scopes, transports, each
// check's status (connected, needs browser sign-in, failed) with a short reason, the tools a
// connected server listed and, for a hosted server, the library template to use instead. A
// definition never leaves the machine and is never printed; reasons are plain words with every
// text of the definition masked.

const ASK_SECONDS = 20;
const REPORT_EVERY_MS = 10 * 60_000;
/** How long one check may take (start, initialize, tools/list). */
export const CHECK_TIMEOUT_MS = 20_000;
/** How many servers are checked at once. */
const CHECKS_AT_ONCE = 4;

/** What one check found. */
export interface CheckOutcome {
    readonly status: 'connected' | 'needsSignIn' | 'failed';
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
 * Checks a server as Claude Code would reach it — starts it (stdio) or calls its URL (http,
 * sse), initializes and lists its tools, in `CHECK_TIMEOUT_MS` at most — and says whether it is
 * connected, needs a browser sign-in (a remote server that answers 401/403 or `invalid_token`
 * while its definition has no Authorization header: an OAuth server, which a headless
 * `claude -p` cannot sign in to) or failed, and why in a few plain words. Its stderr is not
 * read and no text of the definition is reported.
 */
export async function checkServer(
    server: ClaudeMcpServer,
    stop: AbortSignal,
    timeoutMs = CHECK_TIMEOUT_MS,
): Promise<CheckOutcome> {
    const definition = expandDefinition(server.definition, process.env);
    const failed = (reason: string, suggestedTemplate: string | null = null): CheckOutcome => ({
        status: 'failed',
        reason: masked(reason, definitionTexts(server.definition)).slice(0, 300),
        tools: null,
        signIn: null,
        suggestedTemplate,
    });
    let transport: Transport;
    let suggestedTemplate: string | null = null;
    let hasAuthorization = false;
    // `uvx …`/`npx …` download the server's packages on a first start (a minute or two), so
    // those get the first-start budget instead of the short check.
    let budgetMs = timeoutMs;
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
            if (installsPackages(command))
                budgetMs = Math.max(timeoutMs, FIRST_START_BUDGET.totalMs);
            const args = Array.isArray(definition['args'])
                ? definition['args'].filter((one): one is string => typeof one === 'string')
                : [];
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
    const onAbort = () => void client.close().catch(() => undefined);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
        await client.connect(transport, { signal });
        const tools = await listServerTools(client, signal);
        return {
            status: 'connected',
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
        await client.close().catch(() => undefined);
    }
}

/** Keeps Landed's list of this machine's Claude Code MCP servers up to date. */
export class WorkerMcpSync {
    private lastReport = 0;
    private lastFingerprint = '';
    private running = false;
    private lastError = '';

    constructor(
        private readonly api: WorkerApiClient,
        private readonly stop: AbortSignal,
    ) {}

    start(): void {
        const interval = setInterval(() => void this.tick(), ASK_SECONDS * 1000);
        this.stop.addEventListener('abort', () => clearInterval(interval), { once: true });
        void this.tick();
    }

    private async tick(): Promise<void> {
        if (this.stop.aborted || this.running) return;
        this.running = true;
        try {
            const wanted = await this.api.mcpRequests(this.stop);
            const fingerprint = await configFingerprint(wanted.repositories);
            const due =
                Date.now() - this.lastReport >= REPORT_EVERY_MS ||
                fingerprint !== this.lastFingerprint ||
                wanted.rescan ||
                wanted.listTools.length > 0;
            if (due) await this.report(wanted);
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
    }

    private async report(wanted: WorkerMcpRequests): Promise<void> {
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
        const toCheck = [...byKey.values()].filter(
            (server) => !onlySome || wanted.listTools.includes(server.name),
        );
        const outcomes = new Map<ClaudeMcpServer, CheckOutcome>();
        const queue = [...toCheck];
        await Promise.all(
            Array.from({ length: Math.min(CHECKS_AT_ONCE, queue.length) }, async () => {
                for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
                    if (this.stop.aborted) return;
                    const outcome = await checkServer(next, this.stop);
                    outcomes.set(next, outcome);
                    rememberCheck(next.name, next.scope, { ...outcome, checkedAt: new Date() });
                    console.log(
                        outcome.status === 'connected'
                            ? `✓ MCP server ${next.name} (${next.scope}): connected, ${outcome.tools?.length ?? 0} tools`
                            : `! MCP server ${next.name} (${next.scope}): ${outcome.status === 'needsSignIn' ? 'needs browser sign-in' : 'failed'} — ${outcome.reason ?? ''}`,
                    );
                }
            }),
        );
        const servers: WorkerMcpReportedServer[] = [...byKey.values()].map((server) => {
            const outcome = outcomes.get(server);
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
                suggestedTemplate: outcome?.suggestedTemplate ?? null,
            };
        });
        await this.api.reportMcp({ servers: servers.slice(0, 200) }, this.stop);
        if (this.lastReport === 0) {
            const names = [...new Set(servers.map(({ name }) => name))];
            console.log(
                names.length === 0
                    ? 'MCP servers in Claude Code here: none'
                    : `MCP servers in Claude Code here: ${names.join(', ')} (names only go to Landed)`,
            );
        }
        this.lastReport = Date.now();
    }
}
