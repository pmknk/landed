import {
    frontmatterOf,
    SKILL_FILE_NAME,
    type AgentModel,
    type ChatItemPlace,
} from '@landed/contracts';

// What a new skill or agent becomes in each place: the path it is written at, and the text of
// an agent file. A Landed item has no path; a repository's is from its root; a machine's is
// under `~/.claude`.

/** Where new items go, as the place control offers them. */
export const ItemPlace = {
    Landed: 'landed',
    Repository: 'repository',
    Machine: 'machine',
} as const satisfies Record<string, ChatItemPlace>;

/** The folder Claude Code reads items from, in a repository and in a home folder. */
const CLAUDE_DIR = '.claude';
const HOME_CLAUDE_DIR = `~/${CLAUDE_DIR}`;
/** An agent file's extension. */
const AGENT_FILE_EXTENSION = '.md';

/** A name as a file name: lower case, words joined by hyphens (`Security reviewer` → `security-reviewer`). */
export function slugOf(name: string): string {
    return name
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

/** An agent's file name from its name; `agent` when nothing of it is left. */
export const agentFileNameOf = (name: string): string => slugOf(name) || 'agent';

/** Where a new skill's SKILL.md goes; null in Landed. */
export function skillPathOf(place: ChatItemPlace, folder: string): string | null {
    if (place === ItemPlace.Landed) return null;
    const root = place === ItemPlace.Repository ? CLAUDE_DIR : HOME_CLAUDE_DIR;
    return `${root}/skills/${folder}/${SKILL_FILE_NAME}`;
}

/** Where a new agent's file goes; null in Landed. */
export function agentPathOf(place: ChatItemPlace, name: string): string | null {
    if (place === ItemPlace.Landed) return null;
    const root = place === ItemPlace.Repository ? CLAUDE_DIR : HOME_CLAUDE_DIR;
    return `${root}/agents/${agentFileNameOf(name)}${AGENT_FILE_EXTENSION}`;
}

/** A new agent as a Claude Code agent file: its frontmatter, then its instructions. */
export function agentFileText(agent: {
    readonly name: string;
    readonly description: string;
    readonly model: AgentModel;
    readonly skills: readonly string[];
    readonly instructions: string;
}): string {
    const head = frontmatterOf({
        name: agentFileNameOf(agent.name),
        description: agent.description || agent.name,
        model: agent.model,
        ...(agent.skills.length > 0 ? { skills: agent.skills.join(', ') } : {}),
    });
    return `${head}\n${agent.instructions.trimEnd()}\n`;
}
