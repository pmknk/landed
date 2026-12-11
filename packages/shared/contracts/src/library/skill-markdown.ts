import { SKILL_FILE_NAME, type SkillSettings } from './skill.schema';

// SKILL.md as Claude Code reads it: a YAML frontmatter (`name`, `description`, and
// `disable-model-invocation: true` for a skill only steps that name use), then the Markdown
// body. The worker writes it so for a run's plugin and for "Save to repository"; the web app
// shows the same text in the editor's preview.

/** Text YAML reads as the same string without quotes: words, spaces and plain punctuation. */
const PLAIN = /^[A-Za-z][\w .,()/'-]*$/;
/** Plain words YAML would read as something other than a string. */
const KEYWORD = /^(true|false|yes|no|on|off|null)$/i;

/** A YAML scalar: plain when that reads the same, else JSON's double quotes (valid YAML). */
const yaml = (value: string): string =>
    PLAIN.test(value) && !value.endsWith(' ') && !KEYWORD.test(value)
        ? value
        : JSON.stringify(value);

/** A YAML frontmatter block of flat fields. */
export function frontmatterOf(fields: Readonly<Record<string, string | boolean>>): string {
    const lines = Object.entries(fields).map(
        ([key, value]) => `${key}: ${typeof value === 'boolean' ? String(value) : yaml(value)}`,
    );
    return `---\n${lines.join('\n')}\n---\n`;
}

/** SKILL.md's whole text for a skill: its frontmatter, a blank line, its body. */
export function skillMarkdownOf(
    skill: Pick<SkillSettings, 'folderName' | 'name' | 'description' | 'invocation' | 'body'>,
): string {
    const head = frontmatterOf({
        name: skill.folderName,
        description: skill.description || skill.name,
        ...(skill.invocation === 'explicit' ? { 'disable-model-invocation': true } : {}),
    });
    return `${head}\n${skill.body}\n`;
}

/** Every file of a skill's folder, SKILL.md first, by path inside the folder. */
export function skillFolderFiles(
    skill: Pick<
        SkillSettings,
        'folderName' | 'name' | 'description' | 'invocation' | 'body' | 'files'
    >,
): { path: string; content: string }[] {
    return [
        { path: SKILL_FILE_NAME, content: skillMarkdownOf(skill) },
        ...skill.files.map(({ path, content }) => ({ path, content })),
    ];
}
