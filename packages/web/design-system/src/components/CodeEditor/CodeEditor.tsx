import { lazy, Suspense, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import {
    DEFAULT_CODE_EDITOR_LABELS,
    DOUBLE_BRACE_TOKENS,
    type CodeEditorLabels,
    type CodeInsertable,
    type CodeLanguage,
    type CodeOutputField,
} from './code-language';

// CodeMirror and its languages are a separate chunk, loaded the first time an editor shows.
const CodeEditorView = lazy(() => import('./CodeEditorView'));

const NONE: readonly never[] = [];

export interface CodeEditorProps {
    readonly value: string;
    readonly onValueChange?: (value: string) => void;
    readonly language: CodeLanguage;
    /** What the header calls the language ("Python · 3.12"); the language's name by default. */
    readonly languageLabel?: string;
    /** Markdown with a YAML front matter (SKILL.md). */
    readonly frontmatter?: boolean;
    readonly readOnly?: boolean;
    /** The code area's least and greatest height (CSS lengths); 8rem and 32rem by default. */
    readonly minHeight?: string;
    readonly maxHeight?: string;
    readonly placeholder?: string;
    /** The editable element's id; a `Field`'s label then names it. */
    readonly id?: string;
    readonly 'aria-label'?: string;
    readonly 'aria-labelledby'?: string;
    readonly 'aria-describedby'?: string;
    readonly 'aria-invalid'?: boolean | 'true' | 'false';
    readonly required?: boolean;
    /** Marks the editor invalid (a `Field` with an error does it through `aria-invalid`). */
    readonly invalid?: boolean;
    /**
     * Highlights placeholders: `true` for `{{…}}`, or a pattern such as `/\{[a-z_]+\}/g`. In
     * JSON a placeholder may stand for a whole value.
     */
    readonly tokens?: boolean | RegExp;
    /** Shows JSON problems in the code; on for JSON by default. */
    readonly lint?: boolean;
    /** Values to insert at the cursor ("Insert value" and the full-screen side panel). */
    readonly insertables?: readonly CodeInsertable[];
    /** The fields the code writes, listed beside the full-screen editor. */
    readonly outputs?: readonly CodeOutputField[];
    readonly outputsText?: ReactNode;
    /** The full-screen editor's title, e.g. a file name, and the line after it. */
    readonly title?: string;
    readonly subtitle?: string;
    /** Shown in the status bar instead of the line count, e.g. a note about secrets. */
    readonly footerNote?: ReactNode;
    /** One line, no gutters or header; Enter adds nothing. */
    readonly singleLine?: boolean;
    /** Before a single line, e.g. "if". */
    readonly prefix?: ReactNode;
    /** The header and status bar; on by default, off for a single line. */
    readonly chrome?: boolean;
    /** The keys hint under the editor ("Tab indents · Esc then Tab leaves the editor"). */
    readonly hint?: boolean;
    /** The full-screen button. */
    readonly expandable?: boolean;
    readonly labels?: Partial<CodeEditorLabels>;
    readonly className?: string;
    /** Given by `Field` to controls that place its label action; unused here. */
    readonly fieldAction?: ReactNode;
}

/**
 * The code editor (CodeMirror 6, loaded on demand): line numbers, the active line, folding,
 * indent guides, bracket matching, Tab to indent (Esc then Tab leaves), find and replace,
 * Format for JSON, Wrap lines, full screen, a status bar, JSON problems with quick fixes and
 * highlighted placeholders. It follows the app's theme. While CodeMirror loads, the code
 * shows as plain text in the same box.
 */
export function CodeEditor({
    value,
    onValueChange,
    language,
    languageLabel,
    frontmatter = false,
    readOnly = false,
    minHeight,
    maxHeight,
    placeholder,
    id,
    required = false,
    invalid = false,
    tokens,
    lint,
    insertables = NONE,
    outputs = NONE,
    outputsText,
    title,
    subtitle,
    footerNote,
    singleLine = false,
    prefix,
    chrome,
    hint = true,
    expandable = true,
    labels: labelsProp,
    className,
    ...aria
}: CodeEditorProps) {
    const labels: CodeEditorLabels = {
        ...DEFAULT_CODE_EDITOR_LABELS,
        ...labelsProp,
        languages: { ...DEFAULT_CODE_EDITOR_LABELS.languages, ...labelsProp?.languages },
    };
    const pattern = tokens === true ? DOUBLE_BRACE_TOKENS : tokens || undefined;
    const isInvalid = invalid || aria['aria-invalid'] === true || aria['aria-invalid'] === 'true';
    const withChrome = chrome ?? !singleLine;
    return (
        <Suspense
            fallback={
                <pre
                    data-slot="code-editor"
                    aria-busy="true"
                    className={cn(
                        'min-w-0 overflow-auto rounded-ctl border border-control bg-background px-3 py-2 font-mono text-[0.8125rem] leading-5 whitespace-pre text-foreground',
                        isInvalid && 'border-err',
                        className,
                    )}
                    style={singleLine ? undefined : { minHeight: minHeight ?? '8rem' }}
                >
                    {value || ' '}
                </pre>
            }
        >
            <CodeEditorView
                value={value}
                onValueChange={onValueChange ?? (() => undefined)}
                language={language}
                languageLabel={languageLabel ?? labels.languages[language]}
                frontmatter={frontmatter}
                readOnly={readOnly || onValueChange === undefined}
                minHeight={minHeight}
                maxHeight={maxHeight}
                placeholder={placeholder}
                id={id}
                ariaLabel={aria['aria-label']}
                ariaLabelledBy={aria['aria-labelledby']}
                ariaDescribedBy={aria['aria-describedby']}
                invalid={isInvalid}
                required={required}
                tokens={pattern}
                lint={lint ?? language === 'json'}
                insertables={insertables}
                outputs={outputs}
                outputsText={outputsText}
                title={title}
                subtitle={subtitle}
                footerNote={footerNote}
                singleLine={singleLine}
                prefix={prefix}
                chrome={withChrome}
                hint={hint}
                expandable={expandable && !singleLine}
                labels={labels}
                className={className}
            />
        </Suspense>
    );
}
