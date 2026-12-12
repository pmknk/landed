// The code editor's languages and the words it shows, without CodeMirror (loaded with the page).

export const CodeLanguage = {
    Bash: 'bash',
    JavaScript: 'javascript',
    Python: 'python',
    Json: 'json',
    Yaml: 'yaml',
    Markdown: 'markdown',
    Plain: 'plain',
} as const;
export type CodeLanguage = (typeof CodeLanguage)[keyof typeof CodeLanguage];

/** The spaces one indent level has, per language (Python's four, the others two). */
export const TAB_SIZE: Record<CodeLanguage, number> = {
    bash: 2,
    javascript: 2,
    python: 4,
    json: 2,
    yaml: 2,
    markdown: 2,
    plain: 2,
};

/** `{{…}}` placeholders, e.g. `{{ticket.key}}` or `{{@Developer.summary}}`. */
export const DOUBLE_BRACE_TOKENS = /\{\{[^{}\n]+\}\}/g;

/** A value the person can insert, e.g. an input as `{issue_key}`. */
export interface CodeInsertable {
    /** What is inserted at the cursor. */
    readonly insert: string;
    /** What the list shows; `insert` when left out. */
    readonly label?: string;
    readonly description?: string;
}

/** A field the code writes, listed beside the full-screen editor. */
export interface CodeOutputField {
    readonly name: string;
    readonly type?: string;
    readonly description?: string;
}

/** Every word the editor shows, in English by default; the shell translates them. */
export interface CodeEditorLabels {
    readonly languages: Record<CodeLanguage, string>;
    readonly format: string;
    readonly wrap: string;
    readonly expand: string;
    readonly find: string;
    readonly done: string;
    readonly close: string;
    readonly insertValue: string;
    readonly insert: string;
    readonly inputs: string;
    readonly inputsText: string;
    readonly outputs: string;
    readonly toolbar: string;
    readonly lines: (count: number) => string;
    readonly problems: (count: number) => string;
    readonly problemAt: (line: number, message: string) => string;
    readonly position: (line: number, column: number) => string;
    readonly spaces: (count: number) => string;
    readonly hintIndents: string;
    readonly hintThen: string;
    readonly hintLeaves: string;
    readonly hintFind: string;
    readonly hintFormat: string;
    readonly fullscreenNote: string;
    readonly valid: string;
}

export const DEFAULT_CODE_EDITOR_LABELS: CodeEditorLabels = {
    languages: {
        bash: 'Bash',
        javascript: 'Node',
        python: 'Python',
        json: 'JSON',
        yaml: 'YAML',
        markdown: 'Markdown',
        plain: 'Text',
    },
    format: 'Format',
    wrap: 'Wrap lines',
    expand: 'Open full screen',
    find: 'Find',
    done: 'Done',
    close: 'Close',
    insertValue: 'Insert value',
    insert: 'Insert',
    inputs: 'Inputs',
    inputsText: 'Click a name to insert it at the cursor.',
    outputs: 'Output fields',
    toolbar: 'Editor tools',
    lines: (count) => (count === 1 ? '1 line' : `${count} lines`),
    problems: (count) => (count === 1 ? '1 problem' : `${count} problems`),
    problemAt: (line, message) => `Line ${line}: ${message}`,
    position: (line, column) => `Ln ${line}, Col ${column}`,
    spaces: (count) => `Spaces: ${count}`,
    hintIndents: 'indents',
    hintThen: 'then',
    hintLeaves: 'leaves the editor',
    hintFind: 'find',
    hintFormat: 'format',
    fullscreenNote: 'Esc closes find, a second Esc closes the editor.',
    valid: 'Valid',
};
