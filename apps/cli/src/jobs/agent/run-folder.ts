import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
    agentFileName,
    agentToolsOf,
    allowedToolsOf,
    RUN_PLUGIN_NAME,
    SKILL_FILE_NAME,
    TOOLS_SERVER,
    type AgentJobSpec,
    type McpServer,
    type Skill,
} from '@landed/contracts';

// A job's run folder, `<worktree>/.landed/run-<jobId>/`: a plugin with the agent and its
// skills (`--plugin-dir`), and the MCP config (`--mcp-config`, with `--strict-mcp-config`):
// the tools server, and the MCP servers of the agent's tool blocks. Their secrets are read on
// the worker and written into the config (0600), never logged: `claude` reads credential
// variables in a remote server's headers as empty, so they are not left to `${VAR}` expansion.
// The folder is removed when the job is over.

/** An MCP server of the agent's tool blocks, with its secrets read. */
export interface RunMcpServer {
    readonly server: McpServer;
    /** The longest its tool calls may take. */
    readonly timeoutSeconds: number;
    readonly env: Readonly<Record<string, string>>;
    readonly headers: Readonly<Record<string, string>>;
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

/** A YAML scalar: JSON's double-quoted strings are valid YAML. */
const yaml = (value: string): string => JSON.stringify(value);

function frontmatter(fields: Readonly<Record<string, string | boolean>>): string {
    const lines = Object.entries(fields).map(
        ([key, value]) => `${key}: ${typeof value === 'boolean' ? String(value) : yaml(value)}`,
    );
    return `---\n${lines.join('\n')}\n---\n`;
}

/** Writes a file at a relative path inside `root`, refusing a path that leaves it. */
async function writeInside(root: string, path: string, content: string): Promise<void> {
    const target = resolve(root, path);
    const inside = relative(root, target);
    if (inside === '' || inside === '..' || inside.startsWith(`..${sep}`)) {
        throw new Error(`A skill file path leaves its folder: ${path}`);
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { mode: 0o600 });
}

export async function writeSkill(skillsDir: string, skill: Skill): Promise<void> {
    const folder = join(skillsDir, skill.folderName);
    const head = frontmatter({
        name: skill.folderName,
        description: skill.description || skill.name,
        ...(skill.invocation === 'explicit' ? { 'disable-model-invocation': true } : {}),
    });
    await writeInside(folder, SKILL_FILE_NAME, `${head}\n${skill.body}\n`);
    for (const file of skill.files) await writeInside(folder, file.path, file.content);
}

/** The tools server's command: this CLI, run by the same Node, as `landed mcp-tools`. */
function toolsServerCommand(jobId: string, endpoint: string): { command: string; args: string[] } {
    const main = resolve(process.argv[1] ?? 'main.js');
    return {
        command: process.execPath,
        args: [main, 'mcp-tools', '--job', jobId, '--endpoint', endpoint],
    };
}

/** The agent's tools served by `landed mcp-tools`: its block tools, then its milestones. */
export const agentToolNamesOf = (spec: AgentJobSpec): string[] => [
    ...spec.tools.map(({ toolName }) => toolName),
    ...spec.milestones.map(({ toolName }) => toolName),
];

/** Writes the run folder of an agent job. */
export async function writeRunFolder(
    path: string,
    jobId: string,
    spec: AgentJobSpec,
    tools: { readonly endpoint: string; readonly key: string },
    servers: readonly RunMcpServer[] = [],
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
    for (const skill of spec.skills) await writeSkill(skillsDir, skill);

    const agent = spec.agent;
    const toolNames = agentToolNamesOf(spec);
    const agentHead = frontmatter({
        name: agentFileName(agent.name),
        description: agent.description || agent.name,
        model: agent.model,
        tools: agentToolsOf(allowedToolsOf(agent, toolNames)).join(', '),
    });
    await mkdir(join(pluginDir, 'agents'), { recursive: true });
    await writeFile(
        join(pluginDir, 'agents', `${agentFileName(agent.name)}.md`),
        `${agentHead}\n${agent.instructions}\n`,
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
