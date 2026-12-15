import type { AgentSettings } from './agent.schema';
import { mcpToolNameOf } from './block.schema';

// How a worker runs an agent: the `claude -p` command line built from the agent's settings.
// Pure, so the web app previews exactly what a worker will run. For each job the worker writes
// a run folder in the ticket's branch folder: a plugin with the agent and its skills, and the
// MCP config of the server that serves the agent's block tools and "Ask a person".

/** The tools every agent has: loading its skills. */
const ALWAYS_ALLOWED = ['Skill'] as const;

/** The settings the command line is built from. */
export type AgentCommandSettings = Pick<
    AgentSettings,
    | 'name'
    | 'model'
    | 'filesAccess'
    | 'commands'
    | 'commandsMode'
    | 'internet'
    | 'sites'
    | 'subAgents'
    | 'maxTurns'
    | 'maxSpendUsd'
    | 'maxMinutes'
>;

/** The limits a run goes by; null for no limit. */
export type AgentLimits = Pick<AgentSettings, 'maxTurns' | 'maxSpendUsd' | 'maxMinutes'>;

/** A test run's turns and spend when the agent has no limit on them: a safety cap. */
export const TEST_RUN_SAFETY_TURNS = 40;
export const TEST_RUN_SAFETY_SPEND_USD = 2;

/**
 * The limits of an agent's test run: the agent's own, with the safety cap in place of "no
 * limit" on turns or spend; its max time as it is.
 */
export function testRunLimitsOf(agent: AgentLimits): AgentLimits {
    return {
        maxTurns: agent.maxTurns ?? TEST_RUN_SAFETY_TURNS,
        maxSpendUsd: agent.maxSpendUsd ?? TEST_RUN_SAFETY_SPEND_USD,
        maxMinutes: agent.maxMinutes,
    };
}

/** The MCP server, on the worker, that serves blocks to agents as tools. */
export const TOOLS_SERVER = 'landed';

/** The plugin a worker packs an agent and its skills in; its agent is `landed-run:<name>`. */
export const RUN_PLUGIN_NAME = 'landed-run';

/** The built-in tool every agent has to ask a person and wait for the answer. */
export const ASK_PERSON_TOOL = `mcp__${TOOLS_SERVER}__ask_person`;

/** Where a job's run folder is, in the ticket's branch folder, as the preview shows it. */
const RUN_FOLDER_PREVIEW = '.landed/run-<job>';

/** Where a worker writes the MCP server config that serves an agent's tools. */
export const TOOLS_MCP_CONFIG = `${RUN_FOLDER_PREVIEW}/tools.json`;

/**
 * The agent's file name in the run plugin, and the name `--agent` finds it by: its name in
 * lower-case kebab case (`Spec writer` → `spec-writer`).
 */
export function agentFileName(agentName: string): string {
    const kebab = agentName
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-+$/, '');
    return kebab === '' ? 'agent' : kebab;
}

/**
 * A block's tool name for `claude`: `mcp__landed__<snake_name>`, its name in lower-case
 * snake case (`Create Jira issue` → `mcp__landed__create_jira_issue`).
 */
export function blockToolName(blockName: string): string {
    const snake = blockName
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
    return `mcp__${TOOLS_SERVER}__${/^[a-z]/.test(snake) ? snake : `block_${snake}`.replace(/_$/, '')}`;
}

/** What a tool's name is made from: a block's name, or an MCP block's server and tool. */
export interface ToolNameSource {
    readonly name: string;
    readonly kind?: string;
    readonly server?: { readonly name: string };
    readonly tool?: string;
}

/**
 * The tool names of an agent's blocks, in order. An MCP block's tool is its server's own,
 * `mcp__<server>__<tool>`, which `claude` reaches directly; every other block is served by
 * Landed's tools server, and a name another block of the list already has, or the built-in
 * `ask_person`, gets `_2`, `_3`… so each tool is told apart.
 */
export function blockToolNames(blocks: readonly ToolNameSource[]): string[] {
    const names: string[] = [];
    const taken = (name: string) => name === ASK_PERSON_TOOL || names.includes(name);
    for (const block of blocks) {
        if (block.kind === 'mcp' && block.server !== undefined && block.tool !== undefined) {
            names.push(mcpToolNameOf(block.server.name, block.tool));
            continue;
        }
        const base = blockToolName(block.name);
        let candidate = base;
        for (let count = 2; taken(candidate); count += 1) candidate = `${base}_${count}`;
        names.push(candidate);
    }
    return names;
}

/**
 * The commands an agent with listed commands, or a repository agent, may not run
 * (`--disallowedTools`, which wins over `--allowedTools`): pushing (Landed pushes only `landed/*` branches,
 * through its Push & PR block), changing remotes or git config, `gh`, and becoming another
 * user. BEST EFFORT, NOT A SANDBOX: Claude Code matches these patterns against the command it
 * is asked to run, so an agent with every command can still get round them (another binary, a
 * script, `sh -c`, an alias). They stop mistakes, not a determined agent.
 */
export const GUARD_RAIL_COMMANDS = [
    'git push *',
    'git push',
    'sudo *',
    'su *',
    'git remote *',
    'git config *',
    'gh *',
] as const;

/**
 * The tools a run is refused, in `--disallowedTools` order: the guard rails — none for an agent
 * with "All commands", which means every command (pushing, `gh` and `sudo` included); a
 * repository agent, which brings its own `allowedTools`, keeps them.
 */
export function disallowedToolsOf(
    agent?: Pick<AgentCommandSettings, 'commandsMode'>,
    ownTools = false,
): string[] {
    if (!ownTools && agent?.commandsMode === 'all') return [];
    return GUARD_RAIL_COMMANDS.map((command) => `Bash(${command})`);
}

/**
 * The tools the agent may use without asking, in `--allowedTools` order: reading files, and
 * editing them with `edit` access; the tools every agent has; each command as `Bash(<command>)`,
 * or plain `Bash` when it may run every command (its listed ones are then unused);
 * then the web, all of it or `WebFetch(domain:<host>)` per site; then `Agent` for helper agents;
 * then its block tools (`mcp__landed__<name>`) and "Ask a person".
 */
export function allowedToolsOf(
    agent: AgentCommandSettings,
    toolNames: readonly string[] = [],
): string[] {
    const tools: string[] = ['Read', 'Grep', 'Glob'];
    if (agent.filesAccess === 'edit') tools.push('Edit', 'Write');
    tools.push(...ALWAYS_ALLOWED);
    if (agent.commandsMode === 'all') tools.push('Bash');
    else tools.push(...agent.commands.map((command) => `Bash(${command})`));
    if (agent.internet === 'any') tools.push('WebSearch', 'WebFetch');
    if (agent.internet === 'sites') {
        tools.push(...agent.sites.map((site) => `WebFetch(domain:${site})`));
    }
    if (agent.subAgents) tools.push('Agent');
    tools.push(...toolNames, ASK_PERSON_TOOL);
    return tools;
}

/** The tool `claude --json-schema` adds for the agent to give its answer with. */
export const STRUCTURED_OUTPUT_TOOL = 'StructuredOutput';

/**
 * The tools the agent has at all, for its definition's `tools` field: each allowed tool by its
 * name, once (`Bash(git diff *)` → `Bash`), and `StructuredOutput`, which the agent answers
 * with: a `tools` list is an allowlist, so a tool left out of it is not offered.
 */
export function agentToolsOf(allowedTools: readonly string[]): string[] {
    const names = allowedTools.map((tool) => tool.replace(/\(.*\)$/, ''));
    return [...new Set([...names, STRUCTURED_OUTPUT_TOOL])];
}

/** The spend limit as `claude` takes it: dollars with two decimals. */
export const budgetOf = (usd: number): string => usd.toFixed(2);

/** The files of one run, as the worker wrote them, and the session it resumes, if any. */
export interface ClaudeRunFiles {
    /** The plugin folder with the agent and its skills (`--plugin-dir`). */
    readonly pluginDir: string;
    /** The MCP config of the tools server (`--mcp-config`). */
    readonly mcpConfig: string;
    /** The JSON Schema of the answer, as JSON text (`--json-schema`); null for a chat's free answer. */
    readonly jsonSchema: string | null;
    /** A chat: stream the answer's text as it is written (`--include-partial-messages`). */
    readonly partialMessages?: boolean;
    /** The session to resume (`--resume`), or null for a new one. */
    readonly resumeSessionId?: string | null;
    /**
     * The other repositories' worktrees the agent works in besides its working directory
     * (`--add-dir`): it may read and edit them, and their `.claude/skills` load.
     */
    readonly addDirs?: readonly string[];
    /** The allowed tools in place of the agent's own (a repository agent's). */
    readonly allowedTools?: readonly string[];
    /** More refused tools: the tools an agent's MCP server filter excludes. */
    readonly disallowedTools?: readonly string[];
}

/**
 * The arguments of `claude` for one job of this agent, in order, with no shell in between:
 * print mode with the prompt (null when it goes on stdin, as a worker always gives it), the agent from the run plugin, the
 * model, `--permission-mode dontAsk` (anything not allowed is refused, never asked), the MCP
 * config of the tools server and no other MCP server, the allowed tools, the guard rails
 * (`--disallowedTools`, except with "All commands"), the limits (a limit
 * that is null, "no limit", has no flag; max time is kept by the worker), the answer's JSON Schema, streamed JSON output and the other repositories' worktrees
 * (`--add-dir`). `toolNames` are the agent's block tools,
 * from `blockToolNames`.
 */
export function claudeCommandArgs(
    agent: AgentCommandSettings,
    prompt: string | null,
    toolNames: readonly string[],
    files: ClaudeRunFiles,
): string[] {
    const denied = [
        ...disallowedToolsOf(agent, files.allowedTools !== undefined),
        ...(files.disallowedTools ?? []),
    ];
    return [
        '-p',
        ...(prompt === null ? [] : [prompt]),
        '--agent',
        `${RUN_PLUGIN_NAME}:${agentFileName(agent.name)}`,
        '--plugin-dir',
        files.pluginDir,
        '--model',
        agent.model,
        '--permission-mode',
        'dontAsk',
        '--mcp-config',
        files.mcpConfig,
        '--strict-mcp-config',
        '--allowedTools',
        (files.allowedTools ?? allowedToolsOf(agent, toolNames)).join(','),
        // The guard rails, best effort, not a sandbox: none with "All commands"; then the
        // tools an MCP server filter excludes.
        ...(denied.length === 0 ? [] : ['--disallowedTools', denied.join(',')]),
        ...(agent.maxTurns === null ? [] : ['--max-turns', String(agent.maxTurns)]),
        ...(agent.maxSpendUsd === null ? [] : ['--max-budget-usd', budgetOf(agent.maxSpendUsd)]),
        ...(files.jsonSchema === null ? [] : ['--json-schema', files.jsonSchema]),
        '--output-format',
        'stream-json',
        '--verbose',
        ...(files.partialMessages === true ? ['--include-partial-messages'] : []),
        ...(files.addDirs ?? []).flatMap((dir) => ['--add-dir', dir]),
        ...(files.resumeSessionId ? ['--resume', files.resumeSessionId] : []),
    ];
}

/** An argument as the preview shows it: in double quotes when a shell would split it. */
const shown = (arg: string): string => (/^[\w./:@=+-]+$/.test(arg) ? arg : `"${arg}"`);

/**
 * The command line a worker runs for one job of this agent, as it is shown: the task piped in
 * (a worker always gives the prompt on stdin: a handoff's prompt carries the previous step's
 * output, too long for a command line on Windows), then one flag and its value per line, each
 * but the last ending in ` \`, with the run folder's files as `.landed/run-<job>/…` and the
 * answer's schema as `<outputs>`; then, with a max time, a comment that the worker stops it
 * after that many minutes.
 */
export function claudeCommandLines(
    agent: AgentCommandSettings,
    task: string,
    toolNames: readonly string[] = [],
    /** The tools an MCP server filter excludes (`--disallowedTools`). */
    deniedTools: readonly string[] = [],
): string[] {
    const args = claudeCommandArgs(agent, null, toolNames, {
        pluginDir: `${RUN_FOLDER_PREVIEW}/plugin`,
        mcpConfig: TOOLS_MCP_CONFIG,
        jsonSchema: '<outputs>',
        disallowedTools: deniedTools,
    });
    const lines: string[] = [];
    for (const [index, arg] of args.entries()) {
        const isFlag = arg.startsWith('-');
        if (index === 0) lines.push(`echo ${shown(task)} | claude ${arg}`);
        else if (isFlag) lines.push(arg);
        else lines[lines.length - 1] += ` ${shown(arg)}`;
    }
    const shownLines = lines.map((line, index) =>
        index === 0 ? `${line} \\` : index === lines.length - 1 ? `  ${line}` : `  ${line} \\`,
    );
    return agent.maxMinutes === null
        ? shownLines
        : [...shownLines, `# stopped after ${agent.maxMinutes} min by the worker`];
}
