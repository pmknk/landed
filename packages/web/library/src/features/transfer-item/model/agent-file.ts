import {
    MAX_AGENT_INSTRUCTIONS_LENGTH,
    MAX_AGENT_LIST_LENGTH,
    type Agent,
    type CreateAgentInput,
    type SkillRef,
} from '@landed/contracts';
import { splitFrontmatter } from '@landed/design-system';
import { importedAgentOf, toolNamesOf } from '../../../shared/lib/scanned-agent';
import { slugOf } from '../../../shared/lib/slug';

// A Landed agent as a Claude Code agent file (`.claude/agents/<name>.md`), and back.

/** The fields of an agent file Landed maps; every other one is kept in the instructions. */
const MAPPED_FIELDS = new Set(['name', 'description', 'model', 'tools', 'skills']);

/** A value as YAML writes it on one line, quoted when it has to be. */
function yamlValue(value: string): string {
    const line = value.replace(/\s+/g, ' ').trim();
    return /^[\w .,()/'-]*$/.test(line) && !/^[-?]/.test(line) && line !== ''
        ? line
        : JSON.stringify(line);
}

/** The agent file's name for a Landed agent: its name as a slug (`Code reviewer` → `code-reviewer`). */
export const agentFileNameOf = (agent: Pick<Agent, 'name'>): string =>
    slugOf(agent.name) || 'agent';

/**
 * A Landed agent as an agent file: name, description, model, the tools its access gives
 * (reading always; Edit and Write when it edits; its commands as `Bash(...)`; the web tools
 * when it reaches the internet; Task when it starts helper agents), its skills by folder, then
 * its instructions. Landed's own settings (limits, rules, checks, block tools) have no place
 * in the file and stay behind.
 */
export function agentFileOf(
    agent: Agent,
    skillFolderOf: (ref: SkillRef) => string | undefined,
): string {
    const tools = ['Read', 'Grep', 'Glob'];
    if (agent.filesAccess === 'edit') tools.push('Edit', 'Write');
    for (const command of agent.commands) tools.push(`Bash(${command})`);
    if (agent.internet !== 'off') tools.push('WebFetch', 'WebSearch');
    if (agent.subAgents) tools.push('Task');
    const skills = agent.skills.flatMap((ref) => {
        const folder = skillFolderOf(ref);
        return folder === undefined ? [] : [folder];
    });
    const lines = [
        '---',
        `name: ${agentFileNameOf(agent)}`,
        `description: ${yamlValue(agent.description || agent.name)}`,
        `model: ${agent.model}`,
        `tools: ${tools.join(', ')}`,
        ...(skills.length > 0 ? [`skills: ${skills.join(', ')}`] : []),
        '---',
        '',
    ];
    return `${lines.join('\n')}${agent.instructions.trimEnd()}\n`;
}

/** A Landed agent made from an agent file, and what of the file did not map. */
export interface MappedAgent {
    readonly input: CreateAgentInput;
    /** What Landed has no setting for, as a person reads it: `tool NotebookRead`, `color`. */
    readonly unmapped: readonly string[];
}

/**
 * An agent file as a Landed agent: name, description, model and tools as the Repo import maps
 * them; its `skills:` by folder name (a Landed skill, else a skill of `repositoryId`).
 * Frontmatter fields Landed has no setting for are kept at the end of the instructions; both
 * are listed as not mapped. Undefined when the file can't be read.
 */
export function mappedAgentOf(
    text: string,
    fileName: string,
    skillRefOf: (folder: string) => SkillRef | undefined,
): MappedAgent | undefined {
    const imported = importedAgentOf({
        path: `.claude/agents/${fileName}.md`,
        commit: '0000000',
        content: text,
        skipped: null,
    });
    if (imported === undefined) return undefined;
    const fields = splitFrontmatter(text)?.fields ?? [];
    const unmapped: string[] = imported.unknownTools.map((tool) => `tool ${tool}`);
    if (imported.noTools) unmapped.push('tools (none listed: Claude Code gives every tool)');
    const skills: SkillRef[] = [];
    const skillsField = fields.find(([key]) => key.toLowerCase() === 'skills');
    for (const folder of skillsField ? toolNamesOf(skillsField[1]) : []) {
        const ref = skillRefOf(folder);
        if (ref === undefined) unmapped.push(`skill ${folder}`);
        else if (skills.length < MAX_AGENT_LIST_LENGTH) skills.push(ref);
    }
    const kept = fields.filter(([key]) => !MAPPED_FIELDS.has(key.toLowerCase()));
    unmapped.push(...kept.map(([key]) => key));
    const instructions =
        kept.length === 0
            ? imported.input.instructions
            : `${imported.input.instructions.trimEnd()}\n\n<!-- From ${fileName}.md, not mapped by Landed:\n${kept
                  .map(([key, value]) => `${key}: ${value}`)
                  .join('\n')}\n-->\n`;
    return {
        input: {
            ...imported.input,
            instructions: instructions.slice(0, MAX_AGENT_INSTRUCTIONS_LENGTH),
            skills,
        },
        unmapped,
    };
}
