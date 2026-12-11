// A Markdown file's YAML frontmatter, as Claude Code's SKILL.md and agent files have it: the
// lines between a first `---` line and the next. Only flat `key: value` lines are read (a
// nested or multi-line value is kept as written), which is all those files use.

export interface Frontmatter {
    /** Its fields in order, values without surrounding quotes. */
    readonly fields: readonly (readonly [string, string])[];
    /** The Markdown after it. */
    readonly body: string;
}

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A YAML scalar as written: surrounding quotes dropped. */
function scalar(raw: string): string {
    const value = raw.trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] ?? '') : value;
}

/** The frontmatter's fields and the body; null when the text starts with none. */
export function splitFrontmatter(text: string): Frontmatter | null {
    const match = FRONTMATTER.exec(text);
    if (!match) return null;
    const fields: [string, string][] = [];
    for (const line of (match[1] ?? '').split(/\r?\n/)) {
        const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (field?.[1] !== undefined) {
            fields.push([field[1], scalar(field[2] ?? '')]);
        } else if (line.trim() !== '' && fields.length > 0) {
            // A continued value (a list item, an indented line): kept with the field above.
            const last = fields[fields.length - 1];
            if (last) last[1] = `${last[1]}\n${line.trim()}`.trim();
        }
    }
    return { fields, body: text.slice(match[0].length).replace(/^\r?\n/, '') };
}
