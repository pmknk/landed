// SKILL.md as Claude Code writes it: an optional YAML frontmatter between `---` lines, then the
// Markdown body. Only the flat `key: value` lines Landed reads are parsed.

export interface SkillMarkdown {
    /** `name:`, when the frontmatter has it. */
    readonly name?: string;
    /** `description:`, when the frontmatter has it. */
    readonly description?: string;
    /** Whether `disable-model-invocation: true` is set: only steps that name it use it. */
    readonly explicitOnly: boolean;
    /** The Markdown after the frontmatter. */
    readonly body: string;
}

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A YAML scalar as written: surrounding quotes dropped. */
function scalar(raw: string): string {
    const value = raw.trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] ?? '') : value;
}

/** Reads SKILL.md's frontmatter (`name`, `description`, `disable-model-invocation`) and body. */
export function parseSkillMarkdown(text: string): SkillMarkdown {
    const match = FRONTMATTER.exec(text);
    if (!match) return { explicitOnly: false, body: text };
    const fields = new Map<string, string>();
    for (const line of (match[1] ?? '').split(/\r?\n/)) {
        const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (field?.[1] !== undefined) fields.set(field[1].toLowerCase(), scalar(field[2] ?? ''));
    }
    return {
        name: fields.get('name') || undefined,
        description: fields.get('description') || undefined,
        explicitOnly: fields.get('disable-model-invocation') === 'true',
        body: text.slice(match[0].length).replace(/^\r?\n/, ''),
    };
}
