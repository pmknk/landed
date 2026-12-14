// CodeMirror's pieces for the code editor: the languages, the theme on the Landed tokens, the
// highlighted placeholders and the JSON problems (squiggle, gutter dot, the message at the end
// of the line with its quick fix). Only CodeEditorView imports this, so it stays in the lazy
// chunk.

import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml';
import {
    HighlightStyle,
    StreamLanguage,
    bracketMatching,
    foldGutter,
    foldKeymap,
    indentOnInput,
    indentUnit,
    syntaxHighlighting,
} from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorState, RangeSet, StateField, type Extension } from '@codemirror/state';
import {
    Decoration,
    EditorView,
    GutterMarker,
    MatchDecorator,
    ViewPlugin,
    WidgetType,
    drawSelection,
    gutter,
    highlightActiveLine,
    highlightActiveLineGutter,
    keymap,
    lineNumbers,
    type DecorationSet,
    type KeyBinding,
    type ViewUpdate,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { indentationMarkers } from '@replit/codemirror-indentation-markers';
import { jsonProblemsOf, type CodeProblem } from './json-problems';
import type { CodeLanguage } from './code-language';

/** The language support of a language; markdown with a YAML front matter when asked. */
export function languageOf(language: CodeLanguage, frontmatter: boolean): Extension {
    switch (language) {
        case 'bash':
            return StreamLanguage.define(shell);
        case 'javascript':
            return javascript();
        case 'python':
            return python();
        case 'json':
            return json();
        case 'yaml':
            return yaml();
        case 'markdown':
            return frontmatter ? yamlFrontmatter({ content: markdown() }) : markdown();
        case 'plain':
            return [];
    }
}

const highlight = HighlightStyle.define([
    {
        tag: [
            tags.keyword,
            tags.controlKeyword,
            tags.definitionKeyword,
            tags.moduleKeyword,
            tags.operatorKeyword,
            tags.self,
        ],
        color: 'var(--code-keyword)',
    },
    { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--code-string)' },
    {
        tag: [tags.number, tags.bool, tags.null, tags.atom, tags.unit],
        color: 'var(--code-number)',
    },
    {
        tag: [
            tags.function(tags.variableName),
            tags.function(tags.propertyName),
            tags.standard(tags.variableName),
        ],
        color: 'var(--code-function)',
    },
    {
        tag: [tags.propertyName, tags.definition(tags.propertyName), tags.attributeName],
        color: 'var(--code-property)',
    },
    { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--code-type)' },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--muted)' },
    { tag: [tags.meta, tags.processingInstruction, tags.contentSeparator], color: 'var(--faint)' },
    { tag: tags.heading, color: 'var(--code-heading)', fontWeight: '600' },
    { tag: tags.strong, fontWeight: '600' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through' },
    { tag: [tags.link, tags.url], color: 'var(--link)' },
    { tag: tags.monospace, color: 'var(--code-string)' },
    { tag: tags.invalid, color: 'var(--err-text)' },
]);

/** The editor's look, all on the tokens, so it follows the app's light or dark theme. */
const theme = EditorView.theme({
    '&': {
        color: 'var(--text)',
        backgroundColor: 'var(--bg)',
        fontSize: '13px',
        height: '100%',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        lineHeight: '20px',
        fontVariantLigatures: 'none',
        minHeight: 'var(--code-min-height, auto)',
        maxHeight: 'var(--code-max-height, none)',
        overflow: 'auto',
    },
    '.cm-content': { padding: '6px 0', caretColor: 'var(--text)' },
    // The editor's box shows the focus ring (focus-within), not the text inside it: inline,
    // the content is marked `data-focus-ring="inside"`; full screen, the dialog is the box.
    '.cm-content:focus-visible': { boxShadow: 'none' },
    '.cm-line': { padding: '0 12px 0 8px' },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '1.5px solid var(--text)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
        { backgroundColor: 'color-mix(in srgb, var(--primary) 24%, transparent)' },
    '.cm-gutters': {
        backgroundColor: 'var(--bg)',
        color: 'var(--faint)',
        border: 'none',
        fontVariantNumeric: 'tabular-nums',
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 14px', minWidth: '34px' },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--primary) 6%, transparent)' },
    '.cm-activeLineGutter': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 6%, transparent)',
        color: 'var(--text)',
        fontWeight: '600',
    },
    '.cm-foldGutter .cm-gutterElement': {
        color: 'var(--faint)',
        padding: '0 2px',
        cursor: 'pointer',
    },
    '.cm-foldPlaceholder': {
        backgroundColor: 'var(--muted-bg)',
        border: '1px solid var(--line-2)',
        color: 'var(--muted)',
        borderRadius: '4px',
        padding: '0 4px',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 18%, transparent)',
        outline: '1px solid color-mix(in srgb, var(--primary) 45%, transparent)',
        borderRadius: '2px',
    },
    '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': {
        backgroundColor: 'var(--err-bg)',
        color: 'var(--err-text)',
    },
    '.cm-searchMatch': {
        backgroundColor: 'var(--mod-bg)',
        outline: '1px solid color-mix(in srgb, var(--mod) 50%, transparent)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: 'color-mix(in srgb, var(--mod) 55%, transparent)',
    },
    '.cm-selectionMatch': {
        backgroundColor: 'color-mix(in srgb, var(--primary) 12%, transparent)',
    },
    '.cm-placeholder': { color: 'var(--muted)' },
    '.cm-panels': {
        backgroundColor: 'var(--surface)',
        color: 'var(--text)',
        fontFamily: 'var(--font-sans)',
        fontSize: '13px',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
    '.cm-search': {
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
        padding: '8px 40px 8px 12px',
    },
    '.cm-search br': { flexBasis: '100%', height: '0' },
    '.cm-search label': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '12px',
        color: 'var(--muted)',
    },
    '.cm-search .cm-textfield': {
        height: '28px',
        minWidth: '16rem',
        padding: '0 8px',
        border: '1px solid var(--control-border)',
        borderRadius: '6px',
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: 'var(--font-mono)',
        fontSize: '12px',
        margin: '0',
    },
    '.cm-search .cm-textfield:focus-visible': {
        outline: '2px solid transparent',
        borderColor: 'var(--indicator)',
        boxShadow: 'var(--focus-ring-control)',
    },
    '.cm-search .cm-button': {
        height: '28px',
        padding: '0 10px',
        border: '1px solid var(--line-2)',
        borderRadius: '6px',
        backgroundColor: 'var(--raised)',
        backgroundImage: 'none',
        color: 'var(--text)',
        fontSize: '12px',
        margin: '0',
    },
    '.cm-search .cm-button:hover': { backgroundColor: 'var(--muted-bg)' },
    '.cm-search .cm-button:focus-visible, .cm-search input[type=checkbox]:focus-visible': {
        outline: '2px solid transparent',
        boxShadow: 'var(--focus-ring)',
    },
    '.cm-search button[name=close]': {
        position: 'absolute',
        top: '8px',
        right: '10px',
        width: '28px',
        height: '28px',
        border: 'none',
        borderRadius: '6px',
        background: 'transparent',
        color: 'var(--muted)',
        fontSize: '18px',
        cursor: 'pointer',
    },
    '.cm-search button[name=close]:hover': {
        backgroundColor: 'var(--muted-bg)',
        color: 'var(--text)',
    },
    '.cm-search input[type=checkbox]': { accentColor: 'var(--primary)' },
    '.cm-tooltip': {
        backgroundColor: 'var(--raised)',
        border: '1px solid var(--line-2)',
        borderRadius: '8px',
        color: 'var(--text)',
        boxShadow: 'var(--shadow-popover)',
    },
    '.cm-code-token, .cm-code-token *': { color: 'var(--info-text) !important' },
    '.cm-code-token': {
        color: 'var(--info-text)',
        backgroundColor: 'var(--info-bg)',
        boxShadow: 'inset 0 0 0 1px var(--info-line)',
        borderRadius: '3px',
    },
    '.cm-problem-mark': {
        textDecoration: 'underline wavy var(--err)',
        textDecorationSkipInk: 'none',
        textUnderlineOffset: '3px',
    },
    '.cm-problem-line': { backgroundColor: 'color-mix(in srgb, var(--err-bg) 70%, transparent)' },
    '.cm-problem-gutter': { width: '14px' },
    '.cm-problem-gutter .cm-gutterElement': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
    },
    '.cm-problem-dot': {
        display: 'inline-block',
        width: '7px',
        height: '7px',
        borderRadius: '999px',
        backgroundColor: 'var(--err)',
    },
    '.cm-problem-widget': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        marginLeft: '16px',
        padding: '0 8px',
        border: '1px solid var(--err-line)',
        borderLeft: '3px solid var(--err)',
        borderRadius: '6px',
        backgroundColor: 'var(--raised)',
        color: 'var(--err-text)',
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        lineHeight: '18px',
        boxShadow: 'var(--shadow-popover)',
        verticalAlign: 'middle',
    },
    '.cm-problem-widget button': {
        border: 'none',
        background: 'none',
        padding: '0',
        color: 'var(--link)',
        font: 'inherit',
        fontWeight: '500',
        cursor: 'pointer',
    },
    '.cm-problem-widget button:hover': { textDecoration: 'underline' },
});

/** Placeholders such as `{{@Agent.field}}`, drawn as small tags. */
export function tokensOf(pattern: RegExp): Extension {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
    const decorator = new MatchDecorator({
        regexp: new RegExp(pattern.source, flags),
        decoration: Decoration.mark({ class: 'cm-code-token' }),
    });
    return ViewPlugin.fromClass(
        class {
            decorations: DecorationSet;
            constructor(view: EditorView) {
                this.decorations = decorator.createDeco(view);
            }
            update(update: ViewUpdate) {
                this.decorations = decorator.updateDeco(update, this.decorations);
            }
        },
        { decorations: (plugin) => plugin.decorations },
    );
}

/** Applies a problem's fix and puts the cursor after it. */
export function applyFix(view: EditorView, problem: CodeProblem): void {
    const { fix } = problem;
    if (!fix) return;
    view.dispatch({
        changes: { from: fix.from, to: fix.to, insert: fix.insert },
        selection: { anchor: fix.from + fix.insert.length },
        scrollIntoView: true,
    });
    view.focus();
}

class ProblemWidget extends WidgetType {
    constructor(
        readonly problem: CodeProblem,
        readonly text: string,
    ) {
        super();
    }
    override eq(other: ProblemWidget): boolean {
        return other.text === this.text && other.problem.fix?.label === this.problem.fix?.label;
    }
    toDOM(view: EditorView): HTMLElement {
        const box = document.createElement('span');
        box.className = 'cm-problem-widget';
        box.setAttribute('aria-hidden', 'true');
        const message = document.createElement('span');
        message.textContent = `⚠ ${this.text}`;
        box.append(message);
        const { fix } = this.problem;
        if (fix && !view.state.readOnly) {
            const button = document.createElement('button');
            button.type = 'button';
            // The status bar has the same fix as a real button for keyboards and readers.
            button.tabIndex = -1;
            button.textContent = fix.label;
            button.addEventListener('mousedown', (event) => {
                event.preventDefault();
                applyFix(view, this.problem);
            });
            box.append(button);
        }
        return box;
    }
    override ignoreEvent(): boolean {
        return true;
    }
}

class ProblemDot extends GutterMarker {
    override toDOM(): Node {
        const dot = document.createElement('span');
        dot.className = 'cm-problem-dot';
        return dot;
    }
}

const PROBLEM_DOT = new ProblemDot();

/**
 * JSON problems: the squiggle under the mistake, a tint on its line, a dot in the gutter and
 * the message with its quick fix at the end of the line. `describe` words the message.
 */
export function jsonProblems(
    tokens: RegExp | undefined,
    describe: (problem: CodeProblem) => string,
): Extension {
    const field = StateField.define<{ problems: CodeProblem[]; decorations: DecorationSet }>({
        create: (state) => build(state.doc.toString()),
        update: (value, transaction) =>
            transaction.docChanged ? build(transaction.newDoc.toString()) : value,
        provide: (one) => EditorView.decorations.from(one, (value) => value.decorations),
    });

    function build(text: string) {
        const problems = jsonProblemsOf(text, { tokens });
        const ranges = problems.flatMap((problem) => {
            const lineStart = text.lastIndexOf('\n', problem.from - 1) + 1;
            const nextBreak = text.indexOf('\n', problem.from);
            const lineEnd = nextBreak === -1 ? text.length : nextBreak;
            const from = Math.min(problem.from, Math.max(lineStart, lineEnd - 1));
            const to = Math.min(Math.max(problem.to, from + 1), lineEnd);
            const one = [
                Decoration.line({ class: 'cm-problem-line' }).range(lineStart),
                Decoration.widget({
                    widget: new ProblemWidget(problem, describe(problem)),
                    side: 1,
                }).range(lineEnd),
            ];
            if (to > from)
                one.splice(1, 0, Decoration.mark({ class: 'cm-problem-mark' }).range(from, to));
            return one;
        });
        return { problems, decorations: Decoration.set(ranges, true) };
    }

    return [
        field,
        gutter({
            class: 'cm-problem-gutter',
            markers: (view) => {
                const { problems } = view.state.field(field);
                return RangeSet.of(
                    problems.map((problem) =>
                        PROBLEM_DOT.range(view.state.doc.lineAt(problem.from).from),
                    ),
                    true,
                );
            },
        }),
    ];
}

export interface BaseSetupOptions {
    readonly tabSize: number;
    readonly singleLine: boolean;
    readonly onFormat: (() => boolean) | null;
    readonly extraKeys: readonly KeyBinding[];
}

/** The parts every editor has; a single-line one has no gutters and refuses line breaks. */
export function baseSetup({
    tabSize,
    singleLine,
    onFormat,
    extraKeys,
}: BaseSetupOptions): Extension {
    const keys: KeyBinding[] = [
        ...extraKeys,
        ...(onFormat ? [{ key: 'Shift-Alt-f', run: () => onFormat() }] : []),
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
    ];
    const common: Extension[] = [
        theme,
        syntaxHighlighting(highlight),
        history(),
        drawSelection(),
        closeBrackets(),
        bracketMatching(),
        EditorState.allowMultipleSelections.of(false),
        EditorState.tabSize.of(tabSize),
        indentUnit.of(' '.repeat(tabSize)),
        search({ top: true }),
        highlightSelectionMatches(),
    ];
    if (singleLine) {
        return [
            ...common,
            EditorState.transactionFilter.of((transaction) =>
                transaction.newDoc.lines > 1 ? [] : transaction,
            ),
            keymap.of([{ key: 'Enter', run: () => true }, ...keys]),
        ];
    }
    return [
        ...common,
        lineNumbers(),
        foldGutter({
            markerDOM: (open) => {
                const marker = document.createElement('span');
                marker.textContent = open ? '⌄' : '›';
                marker.setAttribute('aria-hidden', 'true');
                return marker;
            },
        }),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        indentOnInput(),
        indentationMarkers({
            hideFirstIndent: false,
            colors: {
                light: 'var(--line)',
                dark: 'var(--line)',
                activeLight: 'var(--line-3)',
                activeDark: 'var(--line-3)',
            },
        }),
        keymap.of([...keys, indentWithTab]),
    ];
}
