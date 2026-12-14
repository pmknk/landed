import { SKILL_FILE_NAME, type SkillFile, type SkillSettings } from './skill.schema';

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
    skill: Pick<SkillSettings, 'folderName' | 'name' | 'description' | 'invocation' | 'body'> & {
        readonly extraFrontmatter?: string;
    },
): string {
    const head = frontmatterOf({
        name: skill.folderName,
        description: skill.description || skill.name,
        ...(skill.invocation === 'explicit' ? { 'disable-model-invocation': true } : {}),
    });
    const extra = (skill.extraFrontmatter ?? '').trim();
    const withExtra = extra === '' ? head : head.replace(/---\n$/, `${extra}\n---\n`);
    return `${withExtra}\n${skill.body}\n`;
}

/** One file of a skill's folder as it is written: SKILL.md and the extra files. */
export interface SkillFolderFile {
    readonly path: string;
    /** Text; empty for a binary file. */
    readonly content: string;
    readonly executable: boolean;
    /** A binary file's bytes, by their SHA-256; null for text. */
    readonly blob: SkillFile['blob'];
}

/** Every file of a skill's folder, SKILL.md first, by path inside the folder. */
export function skillFolderFiles(
    skill: Pick<
        SkillSettings,
        'folderName' | 'name' | 'description' | 'invocation' | 'body' | 'files'
    >,
): SkillFolderFile[] {
    return [
        { path: SKILL_FILE_NAME, content: skillMarkdownOf(skill), executable: false, blob: null },
        ...skill.files.map(({ path, content, executable, blob }) => ({
            path,
            content: blob === null ? content : '',
            executable,
            blob,
        })),
    ];
}

/** SKILL.md as read: what its frontmatter says and its Markdown body. */
export interface SkillMarkdown {
    /** `name:`, when the frontmatter has it. */
    readonly name?: string;
    /** `description:`, when the frontmatter has it. */
    readonly description?: string;
    /** Whether `disable-model-invocation: true` is set: only steps that name it use it. */
    readonly explicitOnly: boolean;
    /** The Markdown after the frontmatter. */
    readonly body: string;
    /** The frontmatter lines other than name, description and disable-model-invocation. */
    readonly extraFrontmatter: string;
}

/** The frontmatter fields Landed keeps apart from the extra ones. */
const OWN_FIELDS = new Set(['name', 'description', 'disable-model-invocation']);

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A YAML scalar as written: surrounding quotes dropped. */
function scalar(raw: string): string {
    const value = raw.trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] ?? '') : value;
}

/**
 * Reads SKILL.md's frontmatter (`name`, `description`, `disable-model-invocation`) and body.
 * Only the flat `key: value` lines Landed reads are parsed.
 */
export function parseSkillMarkdown(text: string): SkillMarkdown {
    const match = FRONTMATTER.exec(text);
    if (!match) return { explicitOnly: false, body: text, extraFrontmatter: '' };
    const fields = new Map<string, string>();
    const extra: string[] = [];
    let inOwn = false;
    for (const line of (match[1] ?? '').split(/\r?\n/)) {
        const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (field?.[1] !== undefined) {
            const key = field[1].toLowerCase();
            inOwn = OWN_FIELDS.has(key);
            fields.set(key, scalar(field[2] ?? ''));
            if (!inOwn) extra.push(line);
        } else if (!inOwn) {
            // A list item or a comment under another field: kept as it is.
            extra.push(line);
        }
    }
    return {
        name: fields.get('name') || undefined,
        description: fields.get('description') || undefined,
        explicitOnly: fields.get('disable-model-invocation') === 'true',
        body: text.slice(match[0].length).replace(/^\r?\n/, ''),
        extraFrontmatter: extra.join('\n').trim(),
    };
}
