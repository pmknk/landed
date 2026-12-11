// A Markdown file split at the end of its YAML frontmatter, kept exactly as written, so the
// body alone can be rewritten (Help me write) and the frontmatter put back unchanged.

const HEAD = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

export interface FileParts {
    /** The frontmatter with its fences and line break, or '' when the file has none. */
    readonly head: string;
    readonly body: string;
}

export function fileParts(text: string): FileParts {
    const head = HEAD.exec(text)?.[0] ?? '';
    return { head, body: text.slice(head.length) };
}

/** The file with its body replaced and the frontmatter kept. */
export function withBody(text: string, body: string): string {
    const { head } = fileParts(text);
    return head === '' ? body : `${head}${head.endsWith('\n') ? '' : '\n'}${body}`;
}
