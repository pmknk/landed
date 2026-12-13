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
} from '@landed/contracts';
import { writeSkill, type SkillBlobSource } from '../skill-folders';
import { missingSecretMessage, resolveServer } from '../mcp-block';

// A job's run folder, `<worktree>/.landed/run-<jobId>/`: a plugin with the agent and its
// skills (`--plugin-dir`), and the MCP config (`--mcp-config`, with `--strict-mcp-config`):
// the tools server, and the MCP servers of the agent's tool blocks. Their secrets are read on
// the worker and written into the config (0600), never logged: `claude` reads credential
// variables in a remote server's headers as empty, so they are not left to `${VAR}` expansion.
// Repo skills the agent uses are copied in from the ticket's worktree (`run-agent.ts`).
// The folder is removed when the job is over.

/** An MCP server of the agent's tool blocks, with its secrets read. */
export interface RunMcpServer {
    readonly server: McpServer;
    /** The longest its tool calls may take. */
    readonly timeoutSeconds: number;
    readonly env: Readonly<Record<string, string>>;
    readonly headers: Readonly<Record<string, string>>;
}

/** How long a tool call of a library MCP server may take, in seconds. */
const LIBRARY_SERVER_TIMEOUT_SECONDS = 600;

/**
 * The MCP servers of a run, with their secrets read: the servers of the agent's MCP tool blocks,
 * then the library MCP servers it attaches (those its filter leaves any tool to). A library
 * server takes the place of a block's server of the same name. Logs one line per library
 * server (its name and filter, never a value); an error when a secret is not set.
 */
export async function runMcpServersOf(
    spec: Pick<AgentJobSpec, 'tools' | 'mcpServers'>,
    secrets: Readonly<Record<string, string>>,
    log: (line: string) => void,
): Promise<RunMcpServer[] | { error: string }> {
    const byName = new Map<string, RunMcpServer>();
    for (const { block } of spec.tools) {
        if (block.kind !== 'mcp') continue;
        const resolved = resolveServer(block.server, secrets);
        if ('missing' in resolved) return { error: missingSecretMessage(resolved.missing) };
        byName.set(block.server.name, {
            server: block.server,
            timeoutSeconds: block.timeoutSeconds,
            ...resolved,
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
            server: one.server,
            timeoutSeconds: LIBRARY_SERVER_TIMEOUT_SECONDS,
            ...resolved,
        });
        const summary = mcpFilterSummary(one.filter, one.knownTools);
        const count = summary.count === null ? '' : ` (${summary.count} tools)`;
        shown.push(
            one.filter.mode === 'all'
                ? `${one.server.name} · all tools${count}`
                : one.filter.mode === 'only'
                  ? `${one.server.name} · only ${one.filter.tools.join(', ')}`
                  : `${one.server.name} · all but ${one.filter.tools.join(', ')}${count}`,
        );
    }
    if (shown.length > 0) log(`MCP servers: ${shown.join('; ')}`);
    return [...byName.values()];
}

/** A tool block's server as `claude`'s MCP config holds it. */
function serverConfig({ server, timeoutSeconds, env, headers }: RunMcpServer): object {
    const timeout = timeoutSeconds * 1000;
    return server.transport === 'stdio'
        ? { type: 'stdio', command: server.command, args: [...server.args], env, timeout }
        : { type: 'http', url: server.url, headers, timeout };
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
                    ...Object.fromEntries(
                        servers.map((entry) => [entry.server.name, serverConfig(entry)]),
                    ),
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
