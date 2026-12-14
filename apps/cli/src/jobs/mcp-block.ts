import { statSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { resolveCommand } from '../mcp/command-path';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
    isSecretValue,
    MCP_OK_OUTPUT_KEY,
    mcpInputNameOf,
    type McpBlock,
    type McpEnvVar,
    type McpServer,
    type McpToolInfo,
} from '@landed/contracts';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { childEnv, killProcessTree, trackPid, untrackPid } from '../shared/child-process';
import { failedResult, inputText, type BlockResult, type BlockRunContext } from './block-result';
import { fieldsOf } from './http-block';

// MCP servers on the worker: a tool block's server is started (stdio) or reached (http) with
// `@modelcontextprotocol/sdk`, its tool called with the block's inputs as arguments, and the
// OK output's fields read by JSONPath from the result's structured content, or else from the
// JSON of its text. Env variables and headers may name worker secrets, read here and never
// logged. Any error, a result marked as an error, or the time limit is the built-in Failed.

/** How much of a tool's text result is logged. */
const MAX_LOGGED_TEXT = 4_000;
/** How long listing a server's tools may take. */
const LIST_TIMEOUT_MS = 60_000;

/** The server's env variables and headers with their secrets read; or the secret missing. */
export function resolveServer(
    server: McpServer,
    secrets: Readonly<Record<string, string>>,
): { env: Record<string, string>; headers: Record<string, string> } | { missing: string } {
    const resolve = (
        values: readonly McpEnvVar[],
    ): { values: Record<string, string> } | { missing: string } => {
        const out: Record<string, string> = {};
        for (const { name, value } of values) {
            if (isSecretValue(value)) {
                const secret = secrets[value.secret];
                if (secret === undefined) return { missing: value.secret };
                out[name] = `${value.prefix}${secret}`;
            } else {
                out[name] = value;
            }
        }
        return { values: out };
    };
    const env = resolve(server.env);
    if ('missing' in env) return { missing: env.missing };
    const headers = resolve(server.headers);
    if ('missing' in headers) return { missing: headers.missing };
    return { env: env.values, headers: headers.values };
}

/** Why a server could not be used because a secret is not set. */
export const missingSecretMessage = (secret: string): string =>
    `The secret ${secret} is not set on this worker: run \`landed secret set ${secret}\` there.`;

/** The values read from worker secrets, to keep them out of logs. */
function secretValuesOf(
    server: McpServer,
    resolved: { env: Record<string, string>; headers: Record<string, string> },
): string[] {
    const values: string[] = [];
    for (const { name, value } of server.env) {
        const read = resolved.env[name];
        if (isSecretValue(value) && read !== undefined)
            values.push(read, read.slice(value.prefix.length));
    }
    for (const { name, value } of server.headers) {
        const read = resolved.headers[name];
        if (isSecretValue(value) && read !== undefined)
            values.push(read, read.slice(value.prefix.length));
    }
    return values.filter((value) => value.length >= 4).sort((a, b) => b.length - a.length);
}

/** A line with every secret value in it replaced by `***`. */
function maskValues(line: string, values: readonly string[]): string {
    let out = line;
    for (const value of values) out = out.split(value).join('***');
    return out;
}

/** Connects to the server: starts it in `cwd` (stdio), or reaches it by its URL (http). */
export async function connectServer(
    server: McpServer,
    resolved: { env: Record<string, string>; headers: Record<string, string> },
    options: {
        cwd: string;
        log: (line: string) => void;
        signal: AbortSignal;
        /** Called with the transport before it starts, e.g. to kill its process tree later. */
        onTransport?: (transport: Transport) => void;
    },
): Promise<Client> {
    let transport: Transport;
    if (server.transport === 'stdio') {
        const env = Object.fromEntries(
            Object.entries(childEnv(resolved.env)).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
        );
        // Is the command there, as the system finds it (on Windows through PATHEXT: `npx` is
        // `npx.cmd`, which cross-spawn in the SDK starts through cmd.exe)?
        const found = resolveCommand(server.command, {
            platform: process.platform,
            env,
            cwd: options.cwd,
            isFile: (path) => {
                try {
                    return statSync(path).isFile();
                } catch {
                    return false;
                }
            },
        });
        if (found === null) {
            throw Object.assign(new Error(`spawn ${server.command} ENOENT`), { code: 'ENOENT' });
        }
        const stdio = new StdioClientTransport({
            command: server.command,
            args: [...server.args],
            env,
            cwd: options.cwd,
            stderr: 'pipe',
        });
        const stderr = stdio.stderr as Readable | null;
        if (stderr !== null) {
            const secretValues = secretValuesOf(server, resolved);
            createInterface({ input: stderr }).on('line', (line) =>
                options.log(`[${server.name}] ${maskValues(line, secretValues)}`),
            );
        }
        transport = stdio;
    } else {
        transport = new StreamableHTTPClientTransport(new URL(server.url), {
            requestInit: { headers: resolved.headers },
        });
    }
    const client = new Client({ name: 'landed-worker', version: '1.0.0' });
    const onAbort = () => void client.close().catch(() => undefined);
    options.signal.addEventListener('abort', onAbort, { once: true });
    options.onTransport?.(transport);
    await client.connect(transport, { signal: options.signal });
    return client;
}

/** What a server says about a tool, kept only where it is the expected type. */
function annotationsOf(raw: unknown): McpToolInfo['annotations'] {
    if (typeof raw !== 'object' || raw === null) return null;
    const record = raw as Record<string, unknown>;
    const out: NonNullable<McpToolInfo['annotations']> = {};
    if (typeof record['title'] === 'string') out.title = record['title'].slice(0, 200);
    for (const key of [
        'readOnlyHint',
        'destructiveHint',
        'idempotentHint',
        'openWorldHint',
    ] as const) {
        if (typeof record[key] === 'boolean') out[key] = record[key];
    }
    return Object.keys(out).length === 0 ? null : out;
}

/**
 * Why a server could not be reached, in plain words: its command is not installed, it refused
 * the credentials, it did not answer in time; else the error's own message.
 */
export function connectionErrorOf(
    server: McpServer,
    error: unknown,
    timedOut: boolean,
    waitedSeconds: number = CONNECT_TIMEOUT_MS / 1000,
): string {
    const message = error instanceof Error ? error.message : String(error);
    const code =
        typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
    if (timedOut) return `No answer from ${server.name} within ${waitedSeconds} s.`;
    if (code === 'ENOENT' || /ENOENT|not found/i.test(message)) {
        return server.transport === 'stdio'
            ? `Command not found on this worker: ${server.command}. Install it there or give its full path.`
            : `${server.name} could not be reached: ${message}`;
    }
    if (code === 'EACCES') return `The worker may not run ${server.command} (permission denied).`;
    if (/\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(message)) {
        return `${server.name} refused the credentials (authentication failed). Check the secrets its headers or env read on this worker.`;
    }
    if (/Connection closed/i.test(message)) {
        return `${server.name} closed the connection before it answered. Its own output (above) may say why — a missing key or a wrong argument.`;
    }
    return `${server.name} failed: ${message}`;
}

/** How long a quick check waits for a server to start and answer. */
export const CONNECT_TIMEOUT_MS = 30_000;

/**
 * How long a "Test connection" waits for a server to start and list its tools. A first start
 * of `uvx …`/`npx …` downloads the server's packages first (a hundred and more, a minute or
 * two), so it waits while the server is quiet for `idleMs` — each line it prints starts that
 * wait again — and `totalMs` at most.
 */
export const FIRST_START_BUDGET = { idleMs: 120_000, totalMs: 180_000 } as const;

const PACKAGE_RUNNERS = ['uvx', 'npx', 'bunx', 'pnpx', 'pipx', 'uv', 'pnpm', 'yarn', 'bun'];

/** A program's bare name: `C:\\…\\npx.cmd` → `npx`. */
const programName = (command: string): string =>
    (
        command
            .trim()
            .replace(/^"(.*)"$/, '$1')
            .split(/[\\/]/)
            .pop() ?? ''
    )
        .toLowerCase()
        .replace(/\.(cmd|exe|bat|ps1)$/, '');

/**
 * The command a shell wrapper runs: `cmd /c npx …`, `cmd.exe /d /s /c "npx …"`,
 * `powershell -Command npx …`, `pwsh -c …`, `bash -c "npx …"`; null when it is no wrapper.
 */
export function wrappedCommand(command: string, args: readonly string[]): string | null {
    const shell = programName(command);
    // The flag that takes the command, and whether it may carry it in the same argument
    // (`/c npx …` as one argument).
    const flag =
        shell === 'cmd'
            ? /^\/[ck](?=\s|$)/i
            : shell === 'powershell' || shell === 'pwsh'
              ? /^-(c|command)(?=\s|$)/i
              : ['sh', 'bash', 'zsh', 'dash'].includes(shell)
                ? /^-[a-z]*c[a-z]*(?=\s|$)/i
                : null;
    if (flag === null) return null;
    const at = args.findIndex((one) => flag.test(one.trim()));
    if (at < 0) return null;
    const rest = [(args[at] ?? '').trim().replace(flag, ''), ...args.slice(at + 1)]
        .join(' ')
        .trim()
        .replace(/^[&\s]+/, '');
    const first = /^"([^"]+)"|^'([^']+)'|^(\S+)/.exec(rest);
    return first === null ? null : (first[1] ?? first[2] ?? first[3] ?? null);
}

/**
 * Commands that fetch a server's packages before starting it (`uvx`, `npx`, `bunx`…), also
 * behind a shell wrapper (`cmd /c npx …`, common on Windows).
 */
export function installsPackages(command: string, args: readonly string[] = []): boolean {
    if (PACKAGE_RUNNERS.includes(programName(command))) return true;
    const inner = wrappedCommand(command, args);
    if (inner === null) return false;
    // A quoted whole command line (`/c "npx -y …"`) or a quoted path with spaces.
    return [inner, inner.split(/\s+/)[0] ?? ''].some((one) =>
        PACKAGE_RUNNERS.includes(programName(one)),
    );
}

/**
 * An abort signal for a first start: aborted after `idleMs` without `touch()` (any output of
 * the server), or after `totalMs` in all. `waitedSeconds` says how long it waited.
 */
export function firstStartTimer(budget: { idleMs: number; totalMs: number } = FIRST_START_BUDGET): {
    signal: AbortSignal;
    touch: () => void;
    dispose: () => void;
    waitedSeconds: () => number;
} {
    const controller = new AbortController();
    const started = Date.now();
    let idle = setTimeout(() => controller.abort(), budget.idleMs);
    const total = setTimeout(() => controller.abort(), budget.totalMs);
    return {
        signal: controller.signal,
        touch: () => {
            if (controller.signal.aborted) return;
            clearTimeout(idle);
            idle = setTimeout(() => controller.abort(), budget.idleMs);
        },
        dispose: () => {
            clearTimeout(idle);
            clearTimeout(total);
        },
        waitedSeconds: () => Math.round((Date.now() - started) / 1000),
    };
}

/** The server's tools, with their input schemas. */
export async function listServerTools(client: Client, signal: AbortSignal): Promise<McpToolInfo[]> {
    const tools: McpToolInfo[] = [];
    let cursor: string | undefined;
    do {
        const page = await client.listTools(cursor === undefined ? {} : { cursor }, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]),
        });
        for (const tool of page.tools) {
            tools.push({
                name: tool.name,
                description: tool.description ?? '',
                inputSchema: JSON.parse(
                    JSON.stringify(tool.inputSchema),
                ) as McpToolInfo['inputSchema'],
                annotations: annotationsOf(tool.annotations),
            });
        }
        cursor = page.nextCursor;
    } while (cursor !== undefined);
    return tools;
}

/** The arguments a tool's schema lists, by name. */
function propertiesOf(tool: McpToolInfo | undefined): Record<string, unknown> {
    const properties = tool?.inputSchema['properties'];
    return typeof properties === 'object' && properties !== null && !Array.isArray(properties)
        ? (properties as Record<string, unknown>)
        : {};
}

/** The argument an input is passed as: the tool's argument whose name maps to it, or its own. */
function argumentNameOf(tool: McpToolInfo | undefined, input: string): string {
    const names = Object.keys(propertiesOf(tool));
    return (
        names.find((name) => name === input) ??
        names.find((name) => mcpInputNameOf(name) === input) ??
        input
    );
}

/** The JSON type a tool's schema gives an argument, if any. */
function argumentType(tool: McpToolInfo | undefined, name: string): string | null {
    const property = propertiesOf(tool)[name];
    if (typeof property !== 'object' || property === null) return null;
    const type = (property as Record<string, unknown>)['type'];
    return typeof type === 'string' ? type : null;
}

/** An input as the argument the tool's schema asks for: a number, a boolean, JSON or text. */
function argumentOf(text: string, type: string | null): unknown {
    switch (type) {
        case 'number':
        case 'integer': {
            const number = Number(text);
            return Number.isFinite(number) ? number : text;
        }
        case 'boolean':
            return text === 'true' ? true : text === 'false' ? false : text;
        case 'object':
        case 'array':
            try {
                return JSON.parse(text);
            } catch {
                return text;
            }
        default:
            return text;
    }
}

/** The text parts of a tool's result, joined. */
function textOf(content: readonly unknown[]): string {
    return content
        .map((part) =>
            typeof part === 'object' &&
            part !== null &&
            'type' in part &&
            part.type === 'text' &&
            'text' in part &&
            typeof part.text === 'string'
                ? part.text
                : '',
        )
        .filter((text) => text !== '')
        .join('\n');
}

export async function runMcpBlock(
    block: McpBlock,
    inputs: Readonly<Record<string, unknown>>,
    context: BlockRunContext,
): Promise<BlockResult> {
    const missing = block.inputs.filter(
        ({ name, required }) => required && inputText(inputs[name]) === '',
    );
    if (missing.length > 0) {
        return failedResult(`Missing input: ${missing.map(({ name }) => name).join(', ')}`);
    }
    const resolved = resolveServer(block.server, context.secrets);
    if ('missing' in resolved) return failedResult(missingSecretMessage(resolved.missing));
    const signal = AbortSignal.any([
        context.signal,
        AbortSignal.timeout(block.timeoutSeconds * 1000),
    ]);
    const where =
        block.server.transport === 'stdio' ? block.server.command : new URL(block.server.url).host;
    context.status(`${block.server.name} · ${block.tool}`);
    context.log(`→ ${block.server.name} (${block.server.transport}: ${where}) · ${block.tool}`);
    let client: Client | undefined;
    let transport: Transport | undefined;
    // The server's whole process tree is ended when the block ends (closing the SDK's
    // transport ends only its root: `cmd.exe` on Windows, leaving `npx`/`uvx` and the server).
    const pidOf = (): number | null =>
        transport instanceof StdioClientTransport ? transport.pid : null;
    const started = Date.now();
    try {
        client = await connectServer(block.server, resolved, {
            cwd: context.cwd,
            log: context.log,
            signal,
            onTransport: (made) => (transport = made),
        });
        trackPid(pidOf());
        const tools = await listServerTools(client, signal).catch(() => []);
        const tool = tools.find(({ name }) => name === block.tool);
        if (tools.length > 0 && tool === undefined) {
            return failedResult(`The server ${block.server.name} has no tool ${block.tool}.`);
        }
        const args: Record<string, unknown> = {};
        for (const input of block.inputs) {
            const text = inputText(inputs[input.name]);
            if (text === '' && !input.required) continue;
            const name = argumentNameOf(tool, input.name);
            args[name] = argumentOf(text, argumentType(tool, name));
        }
        const result = await client.callTool({ name: block.tool, arguments: args }, undefined, {
            signal,
            timeout: block.timeoutSeconds * 1000,
        });
        const content = Array.isArray(result.content) ? (result.content as unknown[]) : [];
        const text = textOf(content);
        context.log(
            `← ${result.isError === true ? 'error' : 'result'} (${Date.now() - started} ms)`,
        );
        if (text !== '') {
            context.log(
                text.length > MAX_LOGGED_TEXT
                    ? `${text.slice(0, MAX_LOGGED_TEXT)}… (${text.length} characters)`
                    : text,
            );
        }
        if (result.isError === true) {
            return failedResult(text === '' ? 'The tool answered with an error.' : text);
        }
        let body: unknown = result.structuredContent;
        if (body === undefined) {
            try {
                body = text === '' ? null : JSON.parse(text);
            } catch {
                body = text;
            }
        }
        const output = block.outputs[0];
        if (output === undefined) return failedResult('The block has no OK output.');
        const fields = fieldsOf(output, body);
        if ('error' in fields) return failedResult(fields.error);
        context.log(`Output: ${output.label}`);
        return { output: output.key || MCP_OK_OUTPUT_KEY, data: fields.data };
    } catch (error) {
        if (context.signal.aborted) return failedResult('The job was stopped.');
        if (signal.aborted) {
            return failedResult(`Timed out: no result within ${block.timeoutSeconds} s.`);
        }
        return failedResult(
            `The MCP server failed: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
        const pid = pidOf();
        untrackPid(pid);
        if (typeof pid === 'number') await killProcessTree(pid);
        await client?.close().catch(() => undefined);
    }
}
