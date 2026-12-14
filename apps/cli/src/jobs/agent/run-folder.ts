import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
    agentFileName,
    agentToolsOf,
    allowedToolsOf,
    frontmatterOf,
    RUN_PLUGIN_NAME,
    TOOLS_SERVER,
    mcpFilterSummary,
    mcpServersAccessOf,
    type AgentJobSpec,
    type McpServer,
    type RunMcpServerSource,
} from '@landed/contracts';
import { hostname } from 'node:os';
import {
    expandDefinition,
    findClaudeMcpServer,
    type ClaudeMcpServer,
    type KnownRepository,
} from '../../mcp/claude-mcp-config';
import {
    checkProblemText,
    lastCheckOf,
    runSeenToolsOf,
    type WorkerMcpCheck,
} from '../../mcp/worker-mcp-status';

/**
 * The tool names a connected server has on THIS worker: its own listing, else the tools a real
 * run here saw (a server that signs in through Claude Code); null when neither is known.
 */
function toolNamesHere(name: string, check: WorkerMcpCheck | undefined): string[] | null {
    if (check !== undefined && check.status !== 'connected') return null;
    if (check?.tools !== null && check?.tools !== undefined) {
        return check.tools.map((tool) => tool.name);
    }
    const seen = runSeenToolsOf(name);
    return seen === undefined ? null : [...seen.tools];
}
import { childEnv } from '../../shared/child-process';
import { workerNameOr } from '../../shared/worker-identity';
import { writeSkill, type SkillBlobSource } from '../skill-folders';
import { missingSecretMessage, resolveServer } from '../mcp-block';

// A job's run folder, `<worktree>/.landed/run-<jobId>/`: a plugin with the agent and its
// skills (`--plugin-dir`), and the MCP config (`--mcp-config`, with `--strict-mcp-config`):
// the tools server, and the MCP servers of the agent's tool blocks. Their secrets are read on
// the worker and written into the config (0600), never logged: `claude` reads credential
// variables in a remote server's headers as empty, so they are not left to `${VAR}` expansion.
// Repo skills the agent uses are copied in from the ticket's worktree (`run-agent.ts`).
// Servers from workers are copied from this machine's own Claude Code config, never from
// Landed, which knows only their names.
// The folder is removed when the job is over.

/** An MCP server of the run, as `claude`'s MCP config holds it (secrets read; 0600 file). */
export interface RunMcpServer {
    readonly name: string;
    readonly config: Readonly<Record<string, unknown>>;
}

/** How long a tool call of a library MCP server may take, in seconds. */
const LIBRARY_SERVER_TIMEOUT_SECONDS = 600;

/**
 * The agent's servers from workers that go into the run: turned on for agents, and not
 * shadowed by a library server of the same name (the library's wins).
 */
export function workerSourcesOf(
    spec: Pick<AgentJobSpec, 'mcpServers' | 'workerMcpServers'>,
): RunMcpServerSource[] {
    const library = new Set(spec.mcpServers.map(({ server }) => server.name));
    return spec.workerMcpServers
        .filter(({ name, enabled }) => enabled && !library.has(name))
        .map(({ name, filter, knownTools }) => ({ server: { name }, filter, knownTools }));
}

/**
 * The spec with each server from workers' known tools taken from THIS worker's last check (its
 * own definition may be another version than another worker's), where it connected here.
 */
export async function withThisWorkersMcpTools<T extends Pick<AgentJobSpec, 'workerMcpServers'>>(
    spec: T,
    repositories: readonly KnownRepository[],
    log: (line: string) => void = () => undefined,
): Promise<T> {
    if (spec.workerMcpServers.length === 0) return spec;
    const workerMcpServers = await Promise.all(
        spec.workerMcpServers.map(async (one) => {
            const found = await findClaudeMcpServer(one.name, repositories);
            const check = found === null ? undefined : lastCheckOf(one.name, found.scope);
            if (check?.status !== 'connected') return one;
            const own = toolNamesHere(one.name, check);
            if (own === null) return one;
            // "Only these tools": a tool this worker's version does not have is left out.
            const missing =
                one.filter.mode === 'only'
                    ? one.filter.tools.filter((tool) => !own.includes(tool))
                    : [];
            if (missing.length > 0) {
                log(
                    `! MCP server ${one.name}: ${missing.join(', ')} not on ${workerNameOr(hostname())} (its version here has ${own.join(', ') || 'no tools'}) — left out of this run`,
                );
            }
            return {
                ...one,
                knownTools: own,
                filter:
                    missing.length > 0
                        ? {
                              ...one.filter,
                              tools: one.filter.tools.filter((tool) => own.includes(tool)),
                          }
                        : one.filter,
            };
        }),
    );
    return { ...spec, workerMcpServers };
}

/** How the run reaches its library servers and its servers from workers (`mcpServersAccessOf`). */
export const runMcpAccessOf = (spec: Pick<AgentJobSpec, 'mcpServers' | 'workerMcpServers'>) =>
    mcpServersAccessOf([...spec.mcpServers, ...workerSourcesOf(spec)]);

/** A line for a server and its filter: "jira · all tools (12 tools)". */
function filterLine(name: string, one: RunMcpServerSource): string {
    const summary = mcpFilterSummary(one.filter, one.knownTools);
    const count = summary.count === null ? '' : ` (${summary.count} tools)`;
    return one.filter.mode === 'all'
        ? `${name} · all tools${count}`
        : one.filter.mode === 'only'
          ? `${name} · only ${one.filter.tools.join(', ')}`
          : `${name} · all but ${one.filter.tools.join(', ')}${count}`;
}

/** A library or tool block server as `claude`'s MCP config holds it. */
function serverConfig(
    server: McpServer,
    timeoutSeconds: number,
    resolved: { env: Record<string, string>; headers: Record<string, string> },
): Record<string, unknown> {
    const timeout = timeoutSeconds * 1000;
    return server.transport === 'stdio'
        ? {
              type: 'stdio',
              command: server.command,
              args: [...server.args],
              env: resolved.env,
              timeout,
          }
        : { type: 'http', url: server.url, headers: resolved.headers, timeout };
}

/**
 * The MCP servers of a run, with their secrets read: the servers of the agent's MCP tool blocks,
 * then the library MCP servers it attaches (those its filter leaves any tool to), then its
 * servers from workers — each copied from THIS machine's Claude Code config (`repositories`
 * are the job's, whose local and project servers come before the user's) — and a repository
 * agent's `.mcp.json` servers (`repoMcp`). A library server takes the place of a block's
 * server or a worker's server of the same name (logged). Logs one line per server (its name
 * and filter, never a value); an error when a secret is not set, a server from workers is
 * turned off or this machine's Claude Code does not have it.
 */
export async function runMcpServersOf(
    spec: Pick<AgentJobSpec, 'tools' | 'mcpServers' | 'workerMcpServers'>,
    secrets: Readonly<Record<string, string>>,
    log: (line: string) => void,
    where: {
        readonly repositories: readonly KnownRepository[];
        readonly repoMcp?: readonly ClaudeMcpServer[];
        /**
         * Told of each server from workers whose last check on THIS worker did not connect:
         * the line for the run log ("jira (from mac-studio) isn't connected: needs browser
         * sign-in — its tools are unavailable") and a sentence for the agent's prompt.
         */
        readonly unavailable?: (notice: { line: string; sentence: string }) => void;
    } = { repositories: [] },
): Promise<RunMcpServer[] | { error: string }> {
    const byName = new Map<string, RunMcpServer>();
    for (const { block } of spec.tools) {
        if (block.kind !== 'mcp') continue;
        const resolved = resolveServer(block.server, secrets);
        if ('missing' in resolved) return { error: missingSecretMessage(resolved.missing) };
        byName.set(block.server.name, {
            name: block.server.name,
            config: serverConfig(block.server, block.timeoutSeconds, resolved),
        });
    }
    const used = new Set(mcpServersAccessOf(spec.mcpServers).used);
    const shown: string[] = [];
    for (const one of spec.mcpServers) {
        if (!used.has(one.server.name)) continue;
        const resolved = resolveServer(one.server, secrets);
        if ('missing' in resolved) return { error: missingSecretMessage(resolved.missing) };
        if (byName.has(one.server.name)) {
            log(
                `MCP server ${one.server.name}: the library's server replaces a tool block's of that name`,
            );
        }
        byName.set(one.server.name, {
            name: one.server.name,
            config: serverConfig(one.server, LIBRARY_SERVER_TIMEOUT_SECONDS, resolved),
        });
        shown.push(filterLine(one.server.name, one));
    }
    const library = new Set(spec.mcpServers.map(({ server }) => server.name));
    const workerUsed = new Set(mcpServersAccessOf(workerSourcesOf(spec)).used);
    for (const one of spec.workerMcpServers) {
        if (library.has(one.name)) {
            log(
                `MCP server ${one.name}: the library's server wins over the Claude Code server of that name on this worker`,
            );
            continue;
        }
        if (!one.enabled) {
            return {
                error: `${one.name} is turned off for agents in Landed (MCP servers › From workers): an Owner or an Admin turns it on again.`,
            };
        }
        if (!workerUsed.has(one.name)) continue;
        const found = await findClaudeMcpServer(one.name, where.repositories);
        if (found === null) {
            return {
                error: `${one.name} is not configured in Claude Code on ${workerNameOr(hostname())}.`,
            };
        }
        const worker = workerNameOr(hostname());
        byName.set(one.name, {
            name: one.name,
            config: {
                ...expandDefinition(found.definition, childEnv()),
                timeout: LIBRARY_SERVER_TIMEOUT_SECONDS * 1000,
            },
        });
        const place = `${found.scope}${found.source === 'user' ? '' : ` ${found.source === 'local' ? 'local' : '.mcp.json'}`}`;
        shown.push(
            `${filterLine(one.name, { server: { name: one.name }, ...one })} (worker, ${place})`,
        );
        const check = lastCheckOf(one.name, found.scope);
        if (check !== undefined && check.status !== 'connected') {
            const problem = checkProblemText(check);
            where.unavailable?.({
                line: `${one.name} (from ${worker}) isn't connected: ${problem} — its tools are unavailable`,
                sentence: `The MCP server ${one.name} may be unavailable in this run (${check.status === 'needsSignIn' ? 'Claude Code on this worker needs a sign-in for it' : problem}); do not look for its configuration, and say so if you need it.`,
            });
        }
        // Which definition and which tools this run really allows, from THIS worker's list.
        const ownNames = toolNamesHere(one.name, check);
        const allowedHere =
            one.filter.mode === 'only'
                ? one.filter.tools.filter((tool) => ownNames === null || ownNames.includes(tool))
                : one.filter.mode === 'exclude'
                  ? (ownNames ?? []).filter((tool) => !one.filter.tools.includes(tool))
                  : (ownNames ?? []);
        const missingHere =
            one.filter.mode === 'only' && ownNames !== null
                ? one.filter.tools.filter((tool) => !ownNames.includes(tool))
                : [];
        if (check === undefined || check.status === 'connected')
            log(
                `MCP server ${one.name}: definition from ${worker} (${place}); tools allowed: ${
                    ownNames === null && one.filter.mode !== 'only'
                        ? one.filter.mode === 'all'
                            ? 'all (not listed here yet)'
                            : `all but ${one.filter.tools.join(', ')} (not listed here yet)`
                        : allowedHere.join(', ') || 'none'
                }${missingHere.length > 0 ? `; not on this worker: ${missingHere.join(', ')}` : ''}`,
            );
    }
    for (const one of where.repoMcp ?? []) {
        if (byName.has(one.name)) {
            log(`MCP server ${one.name} of .mcp.json: a server of that name is already in the run`);
            continue;
        }
        byName.set(one.name, {
            name: one.name,
            config: expandDefinition(one.definition, childEnv()),
        });
        shown.push(`${one.name} (repository .mcp.json)`);
    }
    if (shown.length > 0) log(`MCP servers: ${shown.join('; ')}`);
    return [...byName.values()];
}

/** A prompt with a short line per server from workers that is unavailable in the run. */
export function withMcpNotes(prompt: string, notes: readonly string[]): string {
    return notes.length === 0 ? prompt : `${prompt}\n\n${notes.join('\n')}`;
}

export interface RunFolder {
    readonly path: string;
    readonly pluginDir: string;
    readonly mcpConfig: string;
}

/** The tools server's command: this CLI, run by the same Node, as `landed mcp-tools`. */
function toolsServerCommand(jobId: string, endpoint: string): { command: string; args: string[] } {
    const main = resolve(process.argv[1] ?? 'main.js');
    return {
        command: process.execPath,
        args: [main, 'mcp-tools', '--job', jobId, '--endpoint', endpoint],
    };
}

/**
 * The agent's tools served by `landed mcp-tools`: its block tools, its milestones, then
 * `extra` (its memory tools).
 */
export const agentToolNamesOf = (spec: AgentJobSpec, extra: readonly string[] = []): string[] => [
    ...spec.tools.map(({ toolName }) => toolName),
    ...spec.milestones.map(({ toolName }) => toolName),
    ...extra,
];

/**
 * The agent file's body: the agent's own instructions, then each of its Landed instructions
 * under a heading of its name. Repo instructions are not added: Claude Code loads the step's
 * repositories' `CLAUDE.md` and `.claude/rules/` itself.
 */
export function agentInstructionsText(spec: Pick<AgentJobSpec, 'agent' | 'instructions'>): string {
    const parts = [spec.agent.instructions.trimEnd()];
    for (const instruction of spec.instructions) {
        parts.push(`## Instructions: ${instruction.name}\n\n${instruction.body.trim()}`);
    }
    return parts.filter((part) => part !== '').join('\n\n');
}

/** Writes the run folder of an agent job. */
export async function writeRunFolder(
    path: string,
    jobId: string,
    spec: AgentJobSpec,
    tools: { readonly endpoint: string; readonly key: string },
    servers: readonly RunMcpServer[],
    blobs: SkillBlobSource,
    /** The allowed tools in place of the agent's own: a repository agent's. */
    allowedTools?: readonly string[],
    /** Tools served besides its blocks and milestones: its memory tools. */
    extraToolNames: readonly string[] = [],
    /** Its library MCP servers' tools, for the agent file's tool list (`mcpServersAccessOf`). */
    mcpAgentTools: readonly string[] = [],
): Promise<RunFolder> {
    const pluginDir = join(path, 'plugin');
    await mkdir(join(pluginDir, '.claude-plugin'), { recursive: true, mode: 0o700 });
    await writeFile(
        join(pluginDir, '.claude-plugin', 'plugin.json'),
        `${JSON.stringify(
            {
                name: RUN_PLUGIN_NAME,
                version: '1.0.0',
                description: 'The agent and skills of one Landed job.',
            },
            null,
            4,
        )}\n`,
    );

    const skillsDir = join(pluginDir, 'skills');
    for (const skill of spec.skills) await writeSkill(skillsDir, skill, 'run', blobs);

    const agent = spec.agent;
    const toolNames = agentToolNamesOf(spec, extraToolNames);
    const agentHead = frontmatterOf({
        name: agentFileName(agent.name),
        description: agent.description || agent.name,
        model: agent.model,
        tools: agentToolsOf([
            ...(allowedTools ?? allowedToolsOf(agent, toolNames)),
            ...mcpAgentTools,
        ]).join(', '),
    });
    await mkdir(join(pluginDir, 'agents'), { recursive: true });
    await writeFile(
        join(pluginDir, 'agents', `${agentFileName(agent.name)}.md`),
        `${agentHead}\n${agentInstructionsText(spec)}\n`,
    );

    const mcpConfig = join(path, 'tools.json');
    const server = toolsServerCommand(jobId, tools.endpoint);
    await writeFile(
        mcpConfig,
        `${JSON.stringify(
            {
                mcpServers: {
                    ...Object.fromEntries(servers.map((entry) => [entry.name, entry.config])),
                    [TOOLS_SERVER]: {
                        type: 'stdio',
                        command: server.command,
                        args: server.args,
                        env: { LANDED_TOOLS_KEY: tools.key },
                    },
                },
            },
            null,
            4,
        )}\n`,
        { mode: 0o600 },
    );
    return { path, pluginDir, mcpConfig };
}
