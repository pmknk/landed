import { AgentModel } from './agent.schema';
import { ASK_PERSON_TOOL } from './claude-command';
import { frontmatterOf } from './skill-markdown';

// A repository's own agent (`<repo>/.claude/agents/<name>.md`) run as a pipeline step: the
// worker reads the file from the ticket's worktree (the ticket's branch) and runs it the way it
// runs a Landed agent. A machine's agent (`~/.claude/agents/<name>.md`, `machineAgent`) is read
// from the worker's own home and mapped the same way; the skills its `skills:` names are copied
// from `~/.claude/skills/<folder>` into the run. What the file says maps onto the run like this:
//
// - `name`, `description`: the run plugin's agent name and description (the file's name when
//   it has none).
// - `model`: opus, sonnet or haiku when the value names one (a full model name too); anything
//   else (`inherit`, none) runs on Landed's default model.
// - the Markdown body: the agent's instructions. The block's task instructions go in the
//   prompt, as for a Landed agent.
// - `tools`: only Claude Code's file and shell tools are honoured, and only those the file
//   lists: `REPO_AGENT_SAFE_TOOLS` ∩ the file's list (`Bash(git diff *)` keeps its pattern).
//   A file without `tools` (Claude Code would give it every tool) runs read only:
//   `REPO_AGENT_READ_ONLY_TOOLS` (Read, Grep, Glob), and the log says "No tools listed in
//   <file>: read only (Read, Grep, Glob)"; it edits or runs commands only when it lists them.
//   Other tools the file names (WebFetch, Task, MCP tools…) are left out and logged. Every run
//   also has `Skill`, the block's tools and milestones, "Ask a person", the memory tools and
//   `StructuredOutput` (added to the agent's own `tools` list by `agentToolsOf`) — as a Landed
//   agent does, whether or not the file lists tools.

/** The built-in tools a repository agent may be given, when its file lists them. */
export const REPO_AGENT_SAFE_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'] as const;

/** The built-in tools a repository agent whose file lists no tools gets: read only. */
export const REPO_AGENT_READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob'] as const;

/** A repository agent's file as read: its frontmatter fields and its body. */
export interface RepoAgentFile {
    readonly name?: string;
    readonly description?: string;
    readonly model?: string;
    /** The tools it lists; null when it lists none. */
    readonly tools: readonly string[] | null;
    /** The skills its `skills:` names (folder names), none when it names none. */
    readonly skills: readonly string[];
    readonly body: string;
}

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const unquoted = (raw: string): string => {
    const value = raw.trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] ?? '') : value;
};

/** The names of a `tools:` value: `Read, Grep`, `[Read, Grep]` or a YAML list's items. */
export function agentFileToolNames(value: string): string[] {
    return value
        .replace(/^\s*\[|\]\s*$/g, '')
        .split(/,(?![^(]*\))|\n/)
        .map((part) => unquoted(part.trim().replace(/^-\s*/, '')))
        .filter((part) => part !== '');
}

/** Reads an agent file's flat frontmatter (`tools` may be a YAML list) and its body. */
export function parseAgentFile(text: string): RepoAgentFile {
    const match = FRONTMATTER.exec(text);
    if (!match) return { tools: null, skills: [], body: text.trim() };
    const fields = new Map<string, string>();
    let last: string | null = null;
    for (const line of (match[1] ?? '').split(/\r?\n/)) {
        const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (field?.[1] !== undefined) {
            last = field[1].toLowerCase();
            fields.set(last, field[2] ?? '');
        } else if (last !== null && /^\s+-\s*\S/.test(line)) {
            fields.set(last, `${fields.get(last) ?? ''}\n${line}`);
        }
    }
    const fileField = (key: string): string | undefined => {
        const value = fields.get(key);
        return value === undefined ? undefined : unquoted(value) || undefined;
    };
    const tools = fields.get('tools');
    const skills = fields.get('skills');
    return {
        name: fileField('name'),
        description: fileField('description'),
        model: fileField('model'),
        tools: tools === undefined ? null : agentFileToolNames(tools),
        skills: skills === undefined ? [] : agentFileToolNames(skills),
        body: text.slice(match[0].length).trim(),
    };
}

/** The model a file names, as one of Landed's; null for `inherit`, none or another. */
export function repoAgentModelOf(value: string | undefined): AgentModel | null {
    const lower = (value ?? '').toLowerCase();
    return AgentModel.options.find((model) => lower.includes(model)) ?? null;
}

/**
 * The tools a repository agent's run allows (`--allowedTools`), in order: the safe built-in
 * tools its file lists (`REPO_AGENT_READ_ONLY_TOOLS` when it lists none), `Skill`, the block's tools and
 * milestones (`toolNames`) and "Ask a person"; and the tools of its file that were left out.
 */
export function repoAgentAllowedTools(
    fileTools: readonly string[] | null,
    toolNames: readonly string[],
): { readonly allowed: string[]; readonly leftOut: string[] } {
    const safe = new Set<string>(REPO_AGENT_SAFE_TOOLS);
    const listed = fileTools ?? REPO_AGENT_READ_ONLY_TOOLS;
    const builtIn = listed.filter((tool) => safe.has(tool.replace(/\(.*\)$/, '').trim()));
    const leftOut = listed.filter((tool) => !builtIn.includes(tool) && tool !== 'Skill');
    return {
        allowed: [...new Set([...builtIn, 'Skill', ...toolNames, ASK_PERSON_TOOL])],
        leftOut,
    };
}

/** An agent's file name from its name: lower case, words joined by hyphens; `agent` when empty. */
export function agentFileNameOfName(name: string): string {
    const slug = name
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || 'agent';
}

/** A new agent as a Claude Code agent file: its frontmatter, then its instructions. */
export function agentFileTextOf(agent: {
    readonly name: string;
    readonly description: string;
    readonly model: string;
    readonly skills: readonly string[];
    readonly instructions: string;
}): string {
    const head = frontmatterOf({
        name: agentFileNameOfName(agent.name),
        description: agent.description || agent.name,
        model: agent.model,
        ...(agent.skills.length > 0 ? { skills: agent.skills.join(', ') } : {}),
    });
    return `${head}\n${agent.instructions.trimEnd()}\n`;
}
