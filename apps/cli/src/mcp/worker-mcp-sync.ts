import { homedir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { McpServerTool, WorkerMcpReportedServer, WorkerMcpRequests } from '@landed/contracts';
import { CONNECT_TIMEOUT_MS, listServerTools } from '../jobs/mcp-block';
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

// Tells Landed which MCP servers this machine's Claude Code has (`claude-mcp-config.ts`): on
// start, every 10 minutes, when a config file changes and when a person asks (Refresh on the
// MCP servers page). Every 20 s it asks Landed what it wants (`GET …/mcp-servers/requests`).
// The report holds names, scopes, transports and — for the servers Landed asked about — the
// tools a local `tools/list` found (the same SDK calls as Test connection, 30 s at most). A
// definition never leaves the machine and is never printed; a listing's error is in plain
// words with every text of the definition masked.

const ASK_SECONDS = 20;
const REPORT_EVERY_MS = 10 * 60_000;

/** A string with each of `texts` replaced by `***`. */
const masked = (line: string, texts: readonly string[]): string =>
    texts.reduce((out, text) => out.split(text).join('***'), line);

/** Why a listing failed, in plain words, without any text of the definition. */
function probeErrorOf(server: ClaudeMcpServer, error: unknown, timedOut: boolean): string {
    if (timedOut) return `No answer from ${server.name} within ${CONNECT_TIMEOUT_MS / 1000} s.`;
    const message = error instanceof Error ? error.message : String(error);
    const code =
        typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
    if (code === 'ENOENT' || /ENOENT|spawn .* not found/i.test(message)) {
        return `The command of ${server.name} was not found on this worker.`;
    }
    if (/\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(message)) {
        return `${server.name} refused the credentials (authentication failed).`;
    }
    if (/Connection closed/i.test(message)) {
        return `${server.name} closed the connection before it answered.`;
    }
    return masked(`${server.name} failed: ${message}`, definitionTexts(server.definition)).slice(
        0,
        2_000,
    );
}

/** Starts (stdio) or reaches (http, sse) a server as Claude Code would, to list its tools. */
export async function probeTools(
    server: ClaudeMcpServer,
    stop: AbortSignal,
): Promise<{ tools: McpServerTool[] } | { error: string }> {
    const definition = expandDefinition(server.definition, process.env);
    const timeout = AbortSignal.timeout(CONNECT_TIMEOUT_MS);
    const signal = AbortSignal.any([stop, timeout]);
    const strings = (value: unknown): Record<string, string> =>
        typeof value === 'object' && value !== null
            ? Object.fromEntries(
                  Object.entries(value).filter(
                      (entry): entry is [string, string] => typeof entry[1] === 'string',
                  ),
              )
            : {};
    let transport: Transport;
    try {
        if (server.transport === 'stdio') {
            const env = Object.fromEntries(
                Object.entries(childEnv(strings(definition['env']))).filter(
                    (entry): entry is [string, string] => typeof entry[1] === 'string',
                ),
            );
            const args = Array.isArray(definition['args'])
                ? definition['args'].filter((one): one is string => typeof one === 'string')
                : [];
            // Its stderr is not read: it may print what the definition holds.
            transport = new StdioClientTransport({
                command: String(definition['command'] ?? ''),
                args,
                env,
                cwd: server.folder ?? homedir(),
                stderr: 'ignore',
            });
        } else if (server.transport === 'http' || server.transport === 'sse') {
            const url = new URL(String(definition['url'] ?? ''));
            const requestInit = { headers: strings(definition['headers']) };
            transport =
                server.transport === 'http'
                    ? new StreamableHTTPClientTransport(url, { requestInit })
                    : new SSEClientTransport(url, { requestInit });
        } else {
            return { error: `${server.name} uses a transport Landed cannot list tools of.` };
        }
    } catch (error) {
        return { error: probeErrorOf(server, error, false) };
    }
    const client = new Client({ name: 'landed-worker', version: '1.0.0' });
    const onAbort = () => void client.close().catch(() => undefined);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
        await client.connect(transport, { signal });
        const tools = await listServerTools(client, signal);
        return {
            tools: tools.slice(0, 300).map(({ name, description, annotations }) => ({
                name: name.slice(0, 200),
                description: description.slice(0, 4_000),
                annotations,
            })),
        };
    } catch (error) {
        return { error: probeErrorOf(server, error, timeout.aborted) };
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
        const listed = new Set<string>();
        const servers: WorkerMcpReportedServer[] = [];
        for (const server of byKey.values()) {
            let tools: McpServerTool[] | null = null;
            let toolsError: string | null = null;
            if (wanted.listTools.includes(server.name) && !listed.has(server.name)) {
                listed.add(server.name);
                const result = await probeTools(server, this.stop);
                if ('tools' in result) tools = result.tools;
                else toolsError = result.error;
                console.log(
                    'tools' in result
                        ? `✓ MCP server ${server.name} (${server.scope}): ${result.tools.length} tools`
                        : `! MCP server ${server.name} (${server.scope}): ${result.error}`,
                );
            }
            servers.push({
                name: server.name,
                scope: server.scope,
                transport: server.transport,
                tools,
                toolsError,
            });
        }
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
