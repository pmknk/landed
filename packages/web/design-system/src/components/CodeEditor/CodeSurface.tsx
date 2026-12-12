import { Compartment, EditorState, Annotation, type Extension } from '@codemirror/state';
import { EditorView, placeholder as placeholderOf, type KeyBinding } from '@codemirror/view';
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { CodeLanguage } from './code-language';
import type { CodeProblem } from './json-problems';
import { baseSetup, jsonProblems, languageOf, tokensOf } from './setup';

/** Marks the change that copies a new `value` in, so it is not reported back as an edit. */
const External = Annotation.define<boolean>();

export interface CodeSurfaceProps {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly language: CodeLanguage;
    readonly frontmatter: boolean;
    readonly readOnly: boolean;
    readonly wrap: boolean;
    readonly tokens: RegExp | undefined;
    readonly lint: boolean;
    readonly placeholder: string | undefined;
    readonly tabSize: number;
    readonly singleLine: boolean;
    /** ARIA and the id, put on the editable element. */
    readonly contentAttributes: Record<string, string>;
    readonly describe: (problem: CodeProblem) => string;
    readonly onFormat: (() => boolean) | null;
    readonly extraKeys?: readonly KeyBinding[];
    readonly onCursor: (line: number, column: number) => void;
    readonly onView: (view: EditorView | null) => void;
    readonly autoFocus?: boolean;
    readonly className?: string;
    readonly style?: CSSProperties;
}

/** One CodeMirror view, kept in step with `value` and the props. */
export function CodeSurface(props: CodeSurfaceProps) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const config = useRef(new Compartment());
    const latest = useRef(props);
    latest.current = props;

    const {
        language,
        frontmatter,
        readOnly,
        wrap,
        tokens,
        lint,
        placeholder,
        tabSize,
        singleLine,
        contentAttributes,
        extraKeys,
    } = props;
    const attributesKey = JSON.stringify(contentAttributes);
    const tokensKey = tokens ? `${tokens.source}/${tokens.flags}` : '';

    const extensions = useMemo<Extension>(
        () => [
            // First, so its gutter dot comes before the line numbers.
            lint ? jsonProblems(tokens, (problem) => latest.current.describe(problem)) : [],
            baseSetup({
                tabSize,
                singleLine,
                onFormat: () => latest.current.onFormat?.() ?? false,
                extraKeys: extraKeys ?? [],
            }),
            languageOf(language, frontmatter),
            EditorState.readOnly.of(readOnly),
            EditorView.contentAttributes.of({
                ...(JSON.parse(attributesKey) as Record<string, string>),
                ...(readOnly ? { 'aria-readonly': 'true' } : {}),
            }),
            wrap ? EditorView.lineWrapping : [],
            tokens ? tokensOf(tokens) : [],
            placeholder ? placeholderOf(placeholder) : [],
        ],
        // `tokens` is compared by its source.
        [
            language,
            frontmatter,
            readOnly,
            wrap,
            tokensKey,
            lint,
            placeholder,
            tabSize,
            singleLine,
            attributesKey,
            extraKeys,
        ],
    );

    useEffect(() => {
        const parent = host.current;
        if (parent === null) return;
        const created = new EditorView({
            parent,
            state: EditorState.create({
                doc: latest.current.value,
                extensions: [
                    config.current.of(extensions),
                    EditorView.updateListener.of((update) => {
                        if (
                            update.docChanged &&
                            !update.transactions.some((one) => one.annotation(External))
                        ) {
                            latest.current.onChange(update.state.doc.toString());
                        }
                        if (update.selectionSet || update.docChanged) {
                            const head = update.state.selection.main.head;
                            const line = update.state.doc.lineAt(head);
                            latest.current.onCursor(line.number, head - line.from + 1);
                        }
                    }),
                ],
            }),
        });
        view.current = created;
        latest.current.onView(created);
        if (latest.current.autoFocus) created.focus();
        return () => {
            latest.current.onView(null);
            created.destroy();
            view.current = null;
        };
        // The view is made once; the effects below keep it up to date.
    }, []);

    useEffect(() => {
        view.current?.dispatch({ effects: config.current.reconfigure(extensions) });
    }, [extensions]);

    useEffect(() => {
        const current = view.current;
        if (current === null) return;
        const doc = current.state.doc.toString();
        if (doc === props.value) return;
        current.dispatch({
            changes: { from: 0, to: doc.length, insert: props.value },
            annotations: External.of(true),
        });
    }, [props.value]);

    return <div ref={host} className={props.className} style={props.style} />;
}
