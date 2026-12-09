// The tokenizer behind CodeBlock's HTML highlighting. It only cuts a snippet into typed pieces
// of text: it never parses, builds or inserts HTML, so any snippet is shown as its characters.

/** The kinds of token; CodeBlock draws each as a `token-<kind>` span. */
export const HtmlTokenType = {
    Tag: 'tag',
    AttrName: 'attr-name',
    AttrValue: 'attr-value',
    Comment: 'comment',
    Text: 'text',
} as const;
export type HtmlTokenType = (typeof HtmlTokenType)[keyof typeof HtmlTokenType];

export interface HtmlToken {
    readonly type: HtmlTokenType;
    readonly text: string;
}

// Sticky patterns, each tried at the scanner's position. An unclosed comment, declaration or
// quoted value runs to the end of the snippet.
const COMMENT = /<!--[\s\S]*?(?:-->|$)/y;
/** `<!doctype html>` and other `<!…>` declarations: one tag token. */
const DECLARATION = /<![^>]*>?/y;
const TAG_NAME = /<\/?[A-Za-z][\w:-]*/y;
const TAG_END = /\/?>/y;
const WHITESPACE = /\s+/y;
const EQUALS = /=/y;
const ATTR_VALUE = /"[^"]*"?|'[^']*'?|[^\s>"']+/y;
const ATTR_NAME = /[^\s=>/]+/y;
const SLASH = /\//y;
/** Text runs up to the next `<` that can open a tag, a comment or a declaration. */
const TEXT = /[\s\S](?:(?!<[A-Za-z/!])[\s\S])*/y;

/**
 * Splits an HTML snippet into `tag` (a tag's name with its brackets, `=`, `>` and `/>` inside
 * it, a whole `<!doctype …>`), `attr-name`, `attr-value` (with its quotes), `comment` and
 * `text` tokens (everything else, the whitespace inside a tag included). Adjacent tokens of
 * one kind are merged, no token is empty, and the texts joined give back the snippet.
 */
export function tokenizeHtml(code: string): HtmlToken[] {
    const tokens: HtmlToken[] = [];
    let position = 0;

    /** Matches `pattern` at the position; on a match, adds a token of `type` and moves past it. */
    const take = (pattern: RegExp, type: HtmlTokenType): boolean => {
        pattern.lastIndex = position;
        const text = pattern.exec(code)?.[0];
        if (!text) return false;
        position += text.length;
        const last = tokens.at(-1);
        if (last?.type === type) tokens[tokens.length - 1] = { type, text: last.text + text };
        else tokens.push({ type, text });
        return true;
    };

    /** The inside of a tag after its name, up to and including its `>` or `/>`. */
    const takeTagBody = () => {
        while (position < code.length && !take(TAG_END, HtmlTokenType.Tag)) {
            if (take(EQUALS, HtmlTokenType.Tag)) {
                take(ATTR_VALUE, HtmlTokenType.AttrValue);
                continue;
            }
            if (!take(WHITESPACE, HtmlTokenType.Text) && !take(ATTR_NAME, HtmlTokenType.AttrName))
                take(SLASH, HtmlTokenType.Tag);
        }
    };

    while (position < code.length) {
        if (take(COMMENT, HtmlTokenType.Comment) || take(DECLARATION, HtmlTokenType.Tag)) continue;
        if (take(TAG_NAME, HtmlTokenType.Tag)) takeTagBody();
        else take(TEXT, HtmlTokenType.Text);
    }
    return tokens;
}
