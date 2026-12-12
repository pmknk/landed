// A small JSON checker for the code editor: it reads the text the way JSON.parse does but
// answers where the first mistake is, in words people read ("Line 7: expected ',' or '}'"),
// and a quick fix when one is cheap (a missing comma, a trailing comma). Placeholders such as
// `{name}` or `{{@Agent.field}}` may stand where a value goes, since they are filled in before
// the text is sent. It loads with the page (no CodeMirror), so a form can count problems
// before the editor has loaded.

/** A change that fixes a problem: replace `from`–`to` with `insert`. */
export interface CodeFix {
    readonly label: string;
    readonly from: number;
    readonly to: number;
    readonly insert: string;
}

/** One problem in a text: where it is (offsets, 1-based line and column) and what is wrong. */
export interface CodeProblem {
    readonly from: number;
    readonly to: number;
    readonly line: number;
    readonly column: number;
    /** What is wrong, without the line: "expected ',' or '}'". */
    readonly message: string;
    readonly fix?: CodeFix;
}

export interface JsonProblemsOptions {
    /** Placeholders that may stand for a whole value, e.g. `/\{[a-z_]+\}/g`. */
    readonly tokens?: RegExp;
}

class JsonMistake extends Error {
    constructor(
        readonly at: number,
        readonly end: number,
        message: string,
        readonly fix?: CodeFix,
    ) {
        super(message);
    }
}

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);
const LITERALS = ['true', 'false', 'null'] as const;

function quote(char: string): string {
    return `'${char}'`;
}

/** Where a 0-based offset is, as a 1-based line and column. */
export function positionOf(text: string, offset: number): { line: number; column: number } {
    let line = 1;
    let lineStart = 0;
    for (let index = 0; index < offset && index < text.length; index++) {
        if (text[index] === '\n') {
            line++;
            lineStart = index + 1;
        }
    }
    return { line, column: offset - lineStart + 1 };
}

class JsonReader {
    private at = 0;
    private readonly tokens: RegExp | null;

    constructor(
        private readonly text: string,
        tokens: RegExp | undefined,
    ) {
        this.tokens = tokens ? new RegExp(tokens.source, 'y') : null;
    }

    read(): void {
        this.space();
        this.value();
        this.space();
        if (this.at < this.text.length) {
            throw new JsonMistake(this.at, this.wordEnd(), 'unexpected text after the end');
        }
    }

    private space(): void {
        while (this.at < this.text.length && WHITESPACE.has(this.text[this.at] ?? '')) {
            this.at++;
        }
    }

    /** The end of the word or character at `at`, to underline it. */
    private wordEnd(from = this.at): number {
        if (this.text[from] === '"') {
            const close = this.text.indexOf('"', from + 1);
            const lineEnd = this.text.indexOf('\n', from);
            if (close !== -1 && (lineEnd === -1 || close < lineEnd)) return close + 1;
        }
        let end = from;
        while (end < this.text.length && /[\w$@.-]/.test(this.text[end] ?? '')) end++;
        return Math.max(end, Math.min(from + 1, this.text.length));
    }

    private token(): boolean {
        if (this.tokens === null) return false;
        this.tokens.lastIndex = this.at;
        const match = this.tokens.exec(this.text);
        if (match === null || match[0] === '') return false;
        this.at += match[0].length;
        return true;
    }

    /** Whether a value could start here (to offer "Add comma"). */
    private startsValue(): boolean {
        const char = this.text[this.at] ?? '';
        if ('"{[-'.includes(char) || /[0-9]/.test(char)) return true;
        if (this.tokens !== null) {
            this.tokens.lastIndex = this.at;
            if (this.tokens.test(this.text)) return true;
        }
        return LITERALS.some((word) => this.text.startsWith(word, this.at));
    }

    private value(): void {
        const char = this.text[this.at];
        if (char === undefined) {
            throw new JsonMistake(this.text.length, this.text.length, 'expected a value');
        }
        if (this.token()) return;
        if (char === '{') return this.object();
        if (char === '[') return this.array();
        if (char === '"') return this.string();
        if (char === '-' || /[0-9]/.test(char)) return this.number();
        for (const word of LITERALS) {
            if (this.text.startsWith(word, this.at)) {
                this.at += word.length;
                return;
            }
        }
        if (char === "'") {
            throw new JsonMistake(this.at, this.wordEnd(this.at + 1), 'use double quotes');
        }
        throw new JsonMistake(this.at, this.wordEnd(), 'expected a value');
    }

    /** After a member or an element: a comma, or `close`. */
    private next(close: '}' | ']', valueEnd: number): boolean {
        this.space();
        const char = this.text[this.at];
        if (char === ',') {
            const comma = this.at;
            this.at++;
            this.space();
            if (this.text[this.at] === close) {
                throw new JsonMistake(comma, comma + 1, 'remove the trailing comma', {
                    label: 'Remove comma',
                    from: comma,
                    to: comma + 1,
                    insert: '',
                });
            }
            return true;
        }
        if (char === close) {
            this.at++;
            return false;
        }
        const message = `expected ${quote(',')} or ${quote(close)}`;
        if (char === undefined) throw new JsonMistake(this.text.length, this.text.length, message);
        const fix = close === '}' ? this.text[this.at] === '"' : this.startsValue();
        throw new JsonMistake(
            this.at,
            this.wordEnd(),
            message,
            fix ? { label: 'Add comma', from: valueEnd, to: valueEnd, insert: ',' } : undefined,
        );
    }

    private object(): void {
        this.at++;
        this.space();
        if (this.text[this.at] === '}') {
            this.at++;
            return;
        }
        for (;;) {
            this.space();
            if (this.text[this.at] !== '"') {
                throw new JsonMistake(
                    this.at,
                    this.wordEnd(),
                    'expected a property name in double quotes',
                );
            }
            this.string();
            this.space();
            if (this.text[this.at] !== ':') {
                throw new JsonMistake(this.at, this.wordEnd(), `expected ${quote(':')}`);
            }
            this.at++;
            this.space();
            this.value();
            if (!this.next('}', this.at)) return;
        }
    }

    private array(): void {
        this.at++;
        this.space();
        if (this.text[this.at] === ']') {
            this.at++;
            return;
        }
        for (;;) {
            this.space();
            this.value();
            if (!this.next(']', this.at)) return;
        }
    }

    private string(): void {
        const start = this.at;
        this.at++;
        while (this.at < this.text.length) {
            const char = this.text[this.at];
            if (char === '"') {
                this.at++;
                return;
            }
            if (char === '\n') break;
            if (char === '\\') {
                const escaped = this.text[this.at + 1] ?? '';
                if (!'"\\/bfnrtu'.includes(escaped) || escaped === '') {
                    throw new JsonMistake(this.at, this.at + 2, 'unknown escape in a string');
                }
                this.at += escaped === 'u' ? 6 : 2;
                continue;
            }
            this.at++;
        }
        throw new JsonMistake(start, this.at, 'the string has no closing quote', {
            label: 'Close string',
            from: this.at,
            to: this.at,
            insert: '"',
        });
    }

    private number(): void {
        const match = /-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;
        match.lastIndex = this.at;
        const found = match.exec(this.text);
        if (found === null || found[0] === '-' || found[0] === '') {
            throw new JsonMistake(this.at, this.wordEnd(), 'expected a number');
        }
        this.at += found[0].length;
    }
}

/**
 * The first problem in a JSON text, as a list (empty when the text is valid JSON or blank).
 * JSON stops at its first mistake, so there is at most one.
 */
export function jsonProblemsOf(text: string, options: JsonProblemsOptions = {}): CodeProblem[] {
    if (text.trim() === '') return [];
    try {
        new JsonReader(text, options.tokens).read();
        return [];
    } catch (error) {
        if (!(error instanceof JsonMistake)) throw error;
        const { line, column } = positionOf(text, error.at);
        return [
            {
                from: error.at,
                to: Math.max(error.end, error.at),
                line,
                column,
                message: error.message,
                ...(error.fix ? { fix: error.fix } : {}),
            },
        ];
    }
}

/**
 * The JSON text pretty-printed with `indent` spaces, or null when it is not valid JSON.
 * Placeholders standing for values are kept as they were.
 */
export function formatJson(text: string, indent = 2, tokens?: RegExp): string | null {
    if (jsonProblemsOf(text, { tokens }).length > 0 || text.trim() === '') return null;
    const kept: string[] = [];
    let source = text;
    if (tokens) {
        // Stand each bare placeholder in for a string while JSON.parse reads the text.
        source = maskTokens(text, tokens, kept);
    }
    try {
        const pretty = JSON.stringify(JSON.parse(source), null, indent);
        return kept.reduce(
            (result, token, index) => result.replace(`"\u0000${index}\u0000"`, token),
            pretty,
        );
    } catch {
        return null;
    }
}

/** Replaces placeholders outside strings with `"\0<n>\0"` and keeps them in `kept`. */
function maskTokens(text: string, tokens: RegExp, kept: string[]): string {
    const sticky = new RegExp(tokens.source, 'y');
    let out = '';
    let inString = false;
    for (let at = 0; at < text.length; ) {
        const char = text[at] ?? '';
        if (inString) {
            out += char;
            if (char === '\\') {
                out += text[at + 1] ?? '';
                at += 2;
                continue;
            }
            if (char === '"') inString = false;
            at++;
            continue;
        }
        if (char === '"') {
            inString = true;
            out += char;
            at++;
            continue;
        }
        sticky.lastIndex = at;
        const match = sticky.exec(text);
        if (match !== null && match[0] !== '') {
            out += `"\u0000${kept.length}\u0000"`;
            kept.push(match[0]);
            at += match[0].length;
            continue;
        }
        out += char;
        at++;
    }
    return out;
}
