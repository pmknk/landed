import type { AgentSettings } from './agent.schema';

// How a worker runs an agent: the `claude -p` command line built from the agent's settings.
// Pure, so the web app previews exactly what a worker will run.

/** The tools every agent has: planning its work and loading its skills. */
const ALWAYS_ALLOWED = ['TodoWrite', 'Skill'] as const;

/** The settings the command line is built from. */
export type AgentCommandSettings = Pick<
    AgentSettings,
    | 'model'
    | 'filesAccess'
    | 'commands'
    | 'internet'
    | 'sites'
    | 'subAgents'
    | 'maxTurns'
    | 'maxSpendUsd'
>;

/** Where a worker writes the MCP server config that serves an agent's block tools. */
export const TOOLS_MCP_CONFIG = '.landed/run/tools.json';

/** The MCP server, on the worker, that serves blocks to agents as tools. */
const TOOLS_SERVER = 'landed';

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

/**
 * The tool names of an agent's blocks, in order; a name another block of the list already
 * has gets `_2`, `_3`… so each tool is told apart.
 */
export function blockToolNames(blocks: readonly { readonly name: string }[]): string[] {
    const names: string[] = [];
    for (const { name } of blocks) {
        const base = blockToolName(name);
        let candidate = base;
        for (let count = 2; names.includes(candidate); count += 1) candidate = `${base}_${count}`;
        names.push(candidate);
    }
    return names;
}

/**
 * The tools the agent may use without asking, in `--allowedTools` order: reading files, and
 * editing them with `edit` access; the tools every agent has; each command as `Bash(<command>)`;
 * then the web, all of it or `WebFetch(domain:<host>)` per site; then `Task` for helper agents;
 * then its block tools (`mcp__landed__<name>`).
 */
export function allowedToolsOf(
    agent: AgentCommandSettings,
    toolNames: readonly string[] = [],
): string[] {
    const tools: string[] = ['Read', 'Grep', 'Glob'];
    if (agent.filesAccess === 'edit') tools.push('Edit', 'Write');
    tools.push(...ALWAYS_ALLOWED);
    tools.push(...agent.commands.map((command) => `Bash(${command})`));
    if (agent.internet === 'any') tools.push('WebSearch', 'WebFetch');
    if (agent.internet === 'sites') {
        tools.push(...agent.sites.map((site) => `WebFetch(domain:${site})`));
    }
    if (agent.subAgents) tools.push('Task');
    tools.push(...toolNames);
    return tools;
}

/** The spend limit as `claude` takes it: dollars with two decimals. */
export const budgetOf = (usd: number): string => usd.toFixed(2);

/**
 * The command line a worker runs for one step of this agent, one argument per line ending in
 * ` \`, as it is shown: `claude -p "<task>"`, the model, `--permission-mode dontAsk` (anything
 * not allowed is refused, never asked), with block tools the MCP config that serves them (and
 * no other MCP server), the allowed tools, the limits and JSON output. `toolNames` are the
 * agent's block tools, from `blockToolNames`.
 */
export function claudeCommandLines(
    agent: AgentCommandSettings,
    task: string,
    toolNames: readonly string[] = [],
): string[] {
    const lines = [
        `claude -p "${task}"`,
        `--model ${agent.model}`,
        '--permission-mode dontAsk',
        ...(toolNames.length > 0
            ? [`--mcp-config ${TOOLS_MCP_CONFIG}`, '--strict-mcp-config']
            : []),
        `--allowedTools "${allowedToolsOf(agent, toolNames).join(',')}"`,
        `--max-turns ${agent.maxTurns}`,
        `--max-budget-usd ${budgetOf(agent.maxSpendUsd)}`,
        '--output-format json',
    ];
    return lines.map((line, index) =>
        index === 0 ? `${line} \\` : index === lines.length - 1 ? `  ${line}` : `  ${line} \\`,
    );
}
