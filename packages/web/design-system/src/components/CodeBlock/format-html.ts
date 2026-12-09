// Lays out an HTML snippet for reading: one element per line, nested elements indented. Like the
// tokenizer it works on text only: it never parses, builds or inserts HTML.

/** Elements that have no closing tag, so they open no level. */
const VOID_ELEMENTS = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'track',
    'wbr',
]);

/** The widest a line may be before an element or its attributes are spread over lines. */
const LINE_WIDTH = 80;
const INDENT = '  ';

const PieceKind = { Open: 'open', Close: 'close', Single: 'single', Text: 'text' } as const;
type PieceKind = (typeof PieceKind)[keyof typeof PieceKind];

interface Piece {
    readonly kind: PieceKind;
    readonly text: string;
    /** The tag's element name, lower case; empty for text. */
    readonly name: string;
}

const TAG_NAME = /^<\/?([A-Za-z][\w:-]*)/;
const ATTRIBUTE = /[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"?|'[^']*'?|[^\s"'<>]+))?/g;

/** The end of the tag that starts at `start` (after its `>`), quotes respected; -1 if unclosed. */
function tagEnd(html: string, start: number): number {
    let quote: string | undefined;
    for (let index = start + 1; index < html.length; index += 1) {
        const char = html[index];
        if (quote !== undefined) {
            if (char === quote) quote = undefined;
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '>') {
            return index + 1;
        }
    }
    return -1;
}

/** The snippet cut into tags, comments and text (whitespace collapsed, blank text left out). */
function piecesOf(html: string): Piece[] {
    const pieces: Piece[] = [];
    const pushText = (text: string) => {
        const collapsed = text.replace(/\s+/g, ' ').trim();
        if (collapsed) pieces.push({ kind: PieceKind.Text, text: collapsed, name: '' });
    };
    let at = 0;
    while (at < html.length) {
        const start = html.indexOf('<', at);
        if (start === -1) {
            pushText(html.slice(at));
            break;
        }
        pushText(html.slice(at, start));
        const isComment = html.startsWith('<!--', start);
        const commentEnd = isComment ? html.indexOf('-->', start + 4) : -1;
        const end = isComment ? (commentEnd === -1 ? -1 : commentEnd + 3) : tagEnd(html, start);
        const name = TAG_NAME.exec(html.slice(start))?.[1]?.toLowerCase();
        if (end === -1 || (!isComment && name === undefined)) {
            // An unclosed tag (a snippet cut inside one) or a lone "<": kept as it is.
            pushText(html.slice(start));
            break;
        }
        const text = html.slice(start, end);
        const kind =
            isComment || name === undefined || text.endsWith('/>') || VOID_ELEMENTS.has(name)
                ? PieceKind.Single
                : text.startsWith('</')
                  ? PieceKind.Close
                  : PieceKind.Open;
        pieces.push({ kind, text, name: name ?? '' });
        at = end;
    }
    return pieces;
}

/** A tag on one line, or, wider than a line, its attributes one per line below its name. */
function tagLines(tag: string, depth: number): string[] {
    const indent = INDENT.repeat(depth);
    if (indent.length + tag.length <= LINE_WIDTH || tag.startsWith('<!--')) return [indent + tag];
    const name = TAG_NAME.exec(tag)?.[0];
    if (name === undefined) return [indent + tag];
    const close = tag.endsWith('/>') ? '/>' : '>';
    const attributes = tag.slice(name.length, tag.length - close.length).match(ATTRIBUTE) ?? [];
    if (attributes.length === 0) return [indent + tag];
    return [
        indent + name,
        ...attributes.map((attribute) => indent + INDENT + attribute),
        indent + close,
    ];
}

/**
 * The snippet laid out for reading: each tag and each run of text on its own line, the content
 * of an element indented by two spaces, an element whose content is only short text (or nothing)
 * kept on one line, and a tag wider than 80 characters spread one attribute per line. Snippets
 * of 80 characters or fewer are returned as they are. Whitespace between tags is not kept, so the
 * result reads like the page code without being byte for byte the same.
 */
export function formatHtml(html: string): string {
    if (html.length <= LINE_WIDTH && !html.includes('\n')) return html;
    const pieces = piecesOf(html);
    const lines: string[] = [];
    let depth = 0;
    for (let index = 0; index < pieces.length; index += 1) {
        const piece = pieces[index] as Piece;
        const indent = INDENT.repeat(depth);
        if (piece.kind === PieceKind.Open) {
            const next = pieces[index + 1];
            const after = pieces[index + 2];
            const closes = (candidate: Piece | undefined) =>
                candidate?.kind === PieceKind.Close && candidate.name === piece.name;
            const inline = closes(next)
                ? { text: piece.text + (next as Piece).text, used: 1 }
                : next?.kind === PieceKind.Text && closes(after)
                  ? { text: piece.text + next.text + (after as Piece).text, used: 2 }
                  : undefined;
            if (inline && indent.length + inline.text.length <= LINE_WIDTH) {
                lines.push(indent + inline.text);
                index += inline.used;
                continue;
            }
            lines.push(...tagLines(piece.text, depth));
            depth += 1;
        } else if (piece.kind === PieceKind.Close) {
            depth = Math.max(0, depth - 1);
            lines.push(INDENT.repeat(depth) + piece.text);
        } else if (piece.kind === PieceKind.Single) {
            lines.push(...tagLines(piece.text, depth));
        } else {
            lines.push(indent + piece.text);
        }
    }
    return lines.join('\n');
}
