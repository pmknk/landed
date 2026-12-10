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

/**
 * The tools the agent may use without asking, in `--allowedTools` order: reading files, and
 * editing them with `edit` access; the tools every agent has; each command as `Bash(<command>)`;
 * then the web, all of it or `WebFetch(domain:<host>)` per site; then `Task` for helper agents.
 */
export function allowedToolsOf(agent: AgentCommandSettings): string[] {
    const tools: string[] = ['Read', 'Grep', 'Glob'];
    if (agent.filesAccess === 'edit') tools.push('Edit', 'Write');
    tools.push(...ALWAYS_ALLOWED);
    tools.push(...agent.commands.map((command) => `Bash(${command})`));
    if (agent.internet === 'any') tools.push('WebSearch', 'WebFetch');
    if (agent.internet === 'sites') {
        tools.push(...agent.sites.map((site) => `WebFetch(domain:${site})`));
    }
    if (agent.subAgents) tools.push('Task');
    return tools;
}

/** The spend limit as `claude` takes it: dollars with two decimals. */
export const budgetOf = (usd: number): string => usd.toFixed(2);

/**
 * The command line a worker runs for one step of this agent, one argument per line ending in
 * ` \`, as it is shown: `claude -p "<task>"`, the model, `--permission-mode dontAsk` (anything
 * not allowed is refused, never asked), the allowed tools, the limits and JSON output.
 */
export function claudeCommandLines(agent: AgentCommandSettings, task: string): string[] {
    const lines = [
        `claude -p "${task}"`,
        `--model ${agent.model}`,
        '--permission-mode dontAsk',
        `--allowedTools "${allowedToolsOf(agent).join(',')}"`,
        `--max-turns ${agent.maxTurns}`,
        `--max-budget-usd ${budgetOf(agent.maxSpendUsd)}`,
        '--output-format json',
    ];
    return lines.map((line, index) =>
        index === 0 ? `${line} \\` : index === lines.length - 1 ? `  ${line}` : `  ${line} \\`,
    );
}
