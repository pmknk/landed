import {
    agentDefaults,
    AgentModel,
    CommandPattern,
    FilesAccess,
    InternetAccess,
    MAX_AGENT_DESCRIPTION_LENGTH,
    MAX_AGENT_INSTRUCTIONS_LENGTH,
    MAX_AGENT_LIST_LENGTH,
    MAX_AGENT_NAME_LENGTH,
    type CreateAgentInput,
    type ScannedAgent,
} from '@landed/contracts';
import { splitFrontmatter } from '@landed/design-system';

// A Claude Code agent file (`.claude/agents/<name>.md`: frontmatter `name`, `description`,
// `model`, `tools`, then the system prompt) as a new Landed agent, copied. Its tools map onto
// the agent's access as far as they go: Read/Grep/Glob read files, Edit/Write edit them,
// Bash(...) are commands, WebFetch/WebSearch reach the internet, Task starts helper agents.

/** What an agent file makes, and what did not map. */
export interface ImportedAgent {
    readonly input: CreateAgentInput;
    /** Tools the file lists that Landed has no setting for. */
    readonly unknownTools: readonly string[];
    /** Whether the file lists no tools (Claude Code then gives it every tool). */
    readonly noTools: boolean;
    /** The file's own name, without `.md`. */
    readonly fileName: string;
}

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const WEB_TOOLS = new Set(['WebFetch', 'WebSearch']);
const AGENT_TOOLS = new Set(['Task', 'Agent']);
/** Tools Landed always gives or that change nothing it sets. */
const IGNORED_TOOLS = new Set(['TodoWrite', 'TodoRead', 'Skill']);

/** The tool names of a `tools:` value: `Read, Grep`, `[Read, Grep]` or a YAML list. */
export function toolNamesOf(value: string): string[] {
    return value
        .replace(/^\[|\]$/g, '')
        .split(/,(?![^(]*\))|\n/)
        .map((part) =>
            part
                .trim()
                .replace(/^-\s*/, '')
                .replace(/^["']|["']$/g, '')
                .trim(),
        )
        .filter((part) => part !== '');
}

/** `code-reviewer` → `Code reviewer`; a name with spaces is kept. */
function displayName(name: string): string {
    const words = name.includes(' ') ? name : name.replace(/[-_]+/g, ' ');
    return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, MAX_AGENT_NAME_LENGTH);
}

/** The model a file names, as one of Landed's three; `sonnet` for `inherit` or none. */
function modelOf(value: string | undefined): AgentModel {
    const lower = (value ?? '').toLowerCase();
    if (lower.includes('opus')) return AgentModel.enum.opus;
    if (lower.includes('haiku')) return AgentModel.enum.haiku;
    return AgentModel.enum.sonnet;
}

/** A new agent from an agent file; undefined when the file could not be read. */
export function importedAgentOf(scanned: ScannedAgent): ImportedAgent | undefined {
    if (scanned.skipped !== null) return undefined;
    const split = splitFrontmatter(scanned.content);
    const fields = new Map((split?.fields ?? []).map(([key, value]) => [key.toLowerCase(), value]));
    const fileName = (scanned.path.split('/').pop() ?? 'agent').replace(/\.md$/, '');
    const tools = fields.has('tools') ? toolNamesOf(fields.get('tools') ?? '') : [];
    const defaults = agentDefaults();
    let filesAccess: FilesAccess = FilesAccess.enum.read;
    let internet: InternetAccess = InternetAccess.enum.off;
    let subAgents = false;
    const commands: string[] = [];
    const unknownTools: string[] = [];
    for (const tool of tools) {
        const bash = /^Bash(?:\((.*)\))?$/.exec(tool);
        if (bash) {
            const pattern = (bash[1] ?? '*').trim() || '*';
            if (CommandPattern.safeParse(pattern).success) commands.push(pattern);
            else unknownTools.push(tool);
        } else if (READ_TOOLS.has(tool)) {
            // Reading files is every agent's floor.
        } else if (EDIT_TOOLS.has(tool)) {
            filesAccess = FilesAccess.enum.edit;
        } else if (WEB_TOOLS.has(tool) || /^Web(Fetch|Search)\(/.test(tool)) {
            internet = InternetAccess.enum.any;
        } else if (AGENT_TOOLS.has(tool)) {
            subAgents = true;
        } else if (!IGNORED_TOOLS.has(tool)) {
            unknownTools.push(tool);
        }
    }
    const name = displayName(fields.get('name') || fileName);
    return {
        fileName,
        noTools: !fields.has('tools'),
        unknownTools,
        input: {
            ...defaults,
            name,
            description: (fields.get('description') ?? '')
                .replace(/\s+/g, ' ')
                .slice(0, MAX_AGENT_DESCRIPTION_LENGTH),
            model: modelOf(fields.get('model')),
            instructions: (split?.body ?? scanned.content).slice(0, MAX_AGENT_INSTRUCTIONS_LENGTH),
            filesAccess,
            commands: [...new Set(commands)].slice(0, MAX_AGENT_LIST_LENGTH),
            internet,
            subAgents,
            // Its project repository's own skills stay usable, as in Claude Code.
            useRepositorySkills: true,
            template: null,
        },
    };
}
