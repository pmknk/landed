// A small reader and writer of the YAML front matter tests and test environments use: flat
// `key: value` lines, lists as `[a, b]` or as `- item` lines under the key, `#` comments. Nothing
// else of YAML is read; a line Landed cannot read is reported, never guessed.

/** A front matter value: a text, or a list of texts. */
export type FrontMatterValue = string | string[];

/** What a front matter block says, by lower-case key, and what could not be read. */
export interface FrontMatter {
    readonly fields: ReadonlyMap<string, FrontMatterValue>;
    /** The Markdown after the front matter. */
    readonly body: string;
    /** Whether the text starts with a front matter block at all. */
    readonly present: boolean;
    /** Lines that are not `key: value`, a list item or a comment, by line number (1-based). */
    readonly problems: readonly string[];
}

const BLOCK = /^---[ \t]*\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/;

/** A value without its trailing `# comment` (a `#` inside quotes stays). */
function withoutComment(raw: string): string {
    let quote: string | null = null;
    for (let index = 0; index < raw.length; index += 1) {
        const char = raw[index];
        if (quote !== null) {
            if (char === quote) quote = null;
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '#' && (index === 0 || /\s/.test(raw[index - 1] ?? ''))) {
            return raw.slice(0, index);
        }
    }
    return raw;
}

/** A scalar as written: trimmed, surrounding quotes dropped. */
function scalarOf(raw: string): string {
    const value = raw.trim();
    const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
    return quoted ? (quoted[2] ?? '') : value;
}

/** A flow list `[a, "b, c", d]` as its items. */
function flowListOf(raw: string): string[] {
    const inner = raw.trim().slice(1, -1);
    const items: string[] = [];
    let current = '';
    let quote: string | null = null;
    for (const char of inner) {
        if (quote !== null) {
            if (char === quote) quote = null;
            current += char;
        } else if (char === '"' || char === "'") {
            quote = char;
            current += char;
        } else if (char === ',') {
            items.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    items.push(current);
    return items.map(scalarOf).filter((item) => item !== '');
}

/** Reads a Markdown text's front matter, if it starts with one. */
export function parseFrontMatter(text: string): FrontMatter {
    const match = BLOCK.exec(text);
    if (!match) return { fields: new Map(), body: text, present: false, problems: [] };
    const fields = new Map<string, FrontMatterValue>();
    const problems: string[] = [];
    let listKey: string | null = null;
    const lines = (match[1] ?? '').split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
        const content = withoutComment(line);
        if (content.trim() === '') continue;
        const item = /^\s+-\s*(.*)$/.exec(content) ?? /^-\s+(.*)$/.exec(content);
        if (item !== null && listKey !== null) {
            const list = fields.get(listKey);
            const value = scalarOf(item[1] ?? '');
            if (Array.isArray(list) && value !== '') list.push(value);
            continue;
        }
        const field = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(content);
        if (field === null) {
            problems.push(`line ${index + 2}: ${line.trim().slice(0, 80)}`);
            continue;
        }
        const key = (field[1] ?? '').toLowerCase();
        const raw = (field[2] ?? '').trim();
        if (raw === '') {
            fields.set(key, []);
            listKey = key;
        } else if (raw.startsWith('[') && raw.endsWith(']')) {
            fields.set(key, flowListOf(raw));
            listKey = null;
        } else {
            fields.set(key, scalarOf(raw));
            listKey = null;
        }
    }
    return {
        fields,
        body: text.slice(match[0].length).replace(/^\r?\n/, ''),
        present: true,
        problems,
    };
}

/** A field as a text: a list reads as its items joined with ", "; missing is empty. */
export function frontMatterText(
    fields: ReadonlyMap<string, FrontMatterValue>,
    key: string,
): string {
    const value = fields.get(key);
    if (value === undefined) return '';
    return Array.isArray(value) ? value.join(', ') : value;
}

/** A field as a list: a text reads as one item, or its comma-separated items. */
export function frontMatterList(
    fields: ReadonlyMap<string, FrontMatterValue>,
    key: string,
): string[] {
    const value = fields.get(key);
    if (value === undefined) return [];
    if (Array.isArray(value)) return value;
    return value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item !== '');
}

/** Text YAML reads as the same string without quotes. */
const PLAIN = /^[A-Za-z0-9][\w .,()/*@:+-]*$/;
const KEYWORD = /^(true|false|yes|no|on|off|null|~)$/i;

/** A YAML scalar: plain when that reads the same, else in double quotes. */
export function yamlScalar(value: string): string {
    return PLAIN.test(value) &&
        !value.endsWith(' ') &&
        !value.includes(': ') &&
        !value.includes(' #') &&
        !KEYWORD.test(value)
        ? value
        : JSON.stringify(value);
}

/** A front matter block: lists as `[a, b]`, empty lists and texts left out unless `keep`. */
export function frontMatterBlock(
    entries: readonly (readonly [string, FrontMatterValue])[],
    keep: readonly string[] = [],
): string {
    const lines: string[] = [];
    for (const [key, value] of entries) {
        if (Array.isArray(value)) {
            if (value.length === 0 && !keep.includes(key)) continue;
            lines.push(`${key}: [${value.map(yamlScalar).join(', ')}]`);
        } else {
            if (value === '' && !keep.includes(key)) continue;
            lines.push(`${key}: ${yamlScalar(value)}`);
        }
    }
    return `---\n${lines.join('\n')}\n---\n`;
}
