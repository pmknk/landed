import { openSearchPanel, closeSearchPanel, searchPanelOpen } from '@codemirror/search';
import type { EditorView } from '@codemirror/view';
import { Braces, FileCode2, Maximize2, Search, TextAlignStart, TriangleAlert } from 'lucide-react';
import {
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';
import { fieldFocusRing, focusRingField, focusRingInside } from '../../lib/focus-ring';
import { Button } from '../Button/Button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '../Dialog/Dialog';
import { Popover, PopoverContent, PopoverTrigger } from '../Popover/Popover';
import { Switch } from '../Switch/Switch';
import {
    TAB_SIZE,
    type CodeEditorLabels,
    type CodeInsertable,
    type CodeLanguage,
    type CodeOutputField,
} from './code-language';
import { CodeSurface } from './CodeSurface';
import { formatJson, jsonProblemsOf, type CodeProblem } from './json-problems';
import { applyFix } from './setup';

const WRAP_KEY = 'landed.code-editor.wrap';

function storedWrap(): boolean {
    try {
        return window.localStorage.getItem(WRAP_KEY) === 'true';
    } catch {
        return false;
    }
}

function storeWrap(wrap: boolean): void {
    try {
        window.localStorage.setItem(WRAP_KEY, String(wrap));
    } catch {
        // Not remembered: it still applies here.
    }
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** A key in a hint: "Tab", "Esc". */
function Key({ children }: { readonly children: ReactNode }) {
    return (
        <kbd className="rounded-[4px] border border-line-2 bg-surface px-1 font-mono text-[0.6875rem] leading-4 text-text-2">
            {children}
        </kbd>
    );
}

export interface CodeEditorViewProps {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    readonly language: CodeLanguage;
    readonly languageLabel: string;
    readonly frontmatter: boolean;
    readonly readOnly: boolean;
    readonly minHeight?: string;
    readonly maxHeight?: string;
    readonly placeholder?: string;
    readonly id?: string;
    readonly ariaLabel?: string;
    readonly ariaLabelledBy?: string;
    readonly ariaDescribedBy?: string;
    readonly invalid: boolean;
    readonly required: boolean;
    readonly tokens?: RegExp;
    readonly lint: boolean;
    readonly insertables: readonly CodeInsertable[];
    readonly outputs: readonly CodeOutputField[];
    readonly outputsText?: ReactNode;
    readonly title?: string;
    readonly subtitle?: string;
    readonly footerNote?: ReactNode;
    readonly singleLine: boolean;
    readonly prefix?: ReactNode;
    readonly chrome: boolean;
    readonly hint: boolean;
    readonly expandable: boolean;
    readonly labels: CodeEditorLabels;
    readonly className?: string;
}

/**
 * The loaded code editor: a header (language, Insert value, Format, Wrap lines, full screen),
 * the CodeMirror view, a status bar (problems or lines; line, column, language, spaces) and
 * the keys hint; or, single line, a field with highlighted values. Full screen is a dialog
 * with find and replace and, when there are any, the values to insert and the output fields.
 */
export default function CodeEditorView(props: CodeEditorViewProps) {
    const {
        value,
        onValueChange,
        language,
        languageLabel,
        readOnly,
        tokens,
        lint,
        labels,
        singleLine,
    } = props;
    const [wrap, setWrapState] = useState(storedWrap);
    const [cursor, setCursor] = useState({ line: 1, column: 1 });
    const [open, setOpen] = useState(false);
    const inline = useRef<EditorView | null>(null);
    const full = useRef<EditorView | null>(null);
    const [labelledBy, setLabelledBy] = useState<string | undefined>(props.ariaLabelledBy);
    const statusId = useId();
    const hintId = useId();
    const tabSize = TAB_SIZE[language];

    const problems = useMemo(
        () => (lint ? jsonProblemsOf(value, { tokens }) : []),
        [lint, value, tokens],
    );
    const lineCount = useMemo(() => value.split('\n').length, [value]);
    const canFormat = language === 'json' && !readOnly;

    function setWrap(next: boolean): void {
        setWrapState(next);
        storeWrap(next);
    }

    function format(view: EditorView | null = inline.current): boolean {
        if (!canFormat || view === null) return false;
        const text = view.state.doc.toString();
        const pretty = formatJson(text, tabSize, tokens);
        if (pretty === null || pretty === text) return true;
        view.dispatch({ changes: { from: 0, to: text.length, insert: pretty } });
        return true;
    }

    function insert(view: EditorView | null, text: string): void {
        if (view === null || readOnly) return;
        view.dispatch(view.state.replaceSelection(text));
        view.focus();
    }

    function describe(problem: CodeProblem): string {
        return labels.problemAt(problem.line, problem.message);
    }

    // The Field's label names the editor: a <label for> cannot name a contenteditable, so
    // the editor is labelled by it, and a click on it puts the cursor in the editor.
    useEffect(() => {
        if (props.ariaLabelledBy || props.ariaLabel || !props.id) return;
        const label = document.querySelector<HTMLLabelElement>(
            `label[for="${CSS.escape(props.id)}"]`,
        );
        if (label === null) return;
        if (label.id === '') label.id = `${props.id}-label`;
        setLabelledBy(label.id);
        const focus = (event: MouseEvent) => {
            event.preventDefault();
            inline.current?.focus();
        };
        label.addEventListener('click', focus);
        return () => label.removeEventListener('click', focus);
    }, [props.id, props.ariaLabel, props.ariaLabelledBy]);

    const describedBy = [props.ariaDescribedBy, problems.length > 0 ? statusId : undefined]
        .filter(Boolean)
        .join(' ');
    const attributes: Record<string, string> = {
        ...(props.id ? { id: props.id } : {}),
        ...(props.ariaLabel ? { 'aria-label': props.ariaLabel } : {}),
        ...(labelledBy && !props.ariaLabel ? { 'aria-labelledby': labelledBy } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        ...(props.invalid || problems.length > 0 ? { 'aria-invalid': 'true' } : {}),
        ...(props.required ? { 'aria-required': 'true' } : {}),
        ...(singleLine ? { 'aria-multiline': 'false' } : {}),
        ...(props.chrome && props.hint ? { 'aria-keyshortcuts': 'Escape Tab' } : {}),
        // The rounded box around the editor draws the ring (focus-within), here and in forced
        // colours, not the square text inside it.
        ...focusRingInside,
    };
    const fullAttributes: Record<string, string> = {
        ...Object.fromEntries(
            Object.entries(attributes).filter(
                ([name]) =>
                    !['id', 'aria-labelledby', 'aria-describedby', 'data-focus-ring'].includes(
                        name,
                    ),
            ),
        ),
        'aria-label': props.title ?? props.ariaLabel ?? languageLabel,
        ...(problems.length > 0 ? { 'aria-describedby': `${statusId}-full` } : {}),
    };
    const invalid = props.invalid || problems.length > 0;
    const problem = problems[0];
    const position = labels.position(cursor.line, cursor.column);
    const surface = {
        value,
        onChange: onValueChange,
        language,
        frontmatter: props.frontmatter,
        readOnly,
        tokens,
        lint,
        placeholder: props.placeholder,
        tabSize,
        singleLine,
        describe,
        onCursor: (line: number, column: number) => setCursor({ line, column }),
    };

    if (singleLine) {
        return (
            <div
                data-slot="code-editor"
                {...focusRingField}
                className={cn(
                    'flex min-w-0 items-center rounded-ctl border border-control bg-background transition-[border-color] duration-150',
                    fieldFocusRing,
                    invalid && 'border-err',
                    readOnly && 'bg-surface',
                    props.className,
                )}
            >
                {props.prefix && (
                    <span className="flex-none border-r border-line px-2.5 font-mono text-small text-muted-foreground">
                        {props.prefix}
                    </span>
                )}
                <CodeSurface
                    {...surface}
                    wrap={false}
                    contentAttributes={attributes}
                    onFormat={null}
                    onView={(view) => {
                        inline.current = view;
                    }}
                    className="min-w-0 flex-1 [&_.cm-content]:py-[3px] [&_.cm-line]:px-2.5 [&_.cm-scroller]:overflow-x-auto [&_.cm-scroller]:overflow-y-hidden [&_.cm-editor]:bg-transparent"
                />
            </div>
        );
    }

    const insertList = (view: () => EditorView | null, after?: () => void) =>
        props.insertables.map((one) => (
            <li key={one.insert}>
                <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => {
                        after?.();
                        // After a popover closes, focus goes back to its trigger first.
                        requestAnimationFrame(() => insert(view(), one.insert));
                    }}
                    className="group flex w-full flex-col items-start gap-0.5 rounded-ctl px-2 py-1.5 text-left hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent disabled:cursor-default"
                >
                    <span className="flex w-full items-baseline justify-between gap-2">
                        <span className="font-mono text-small text-info-text [overflow-wrap:anywhere]">
                            {one.label ?? one.insert}
                        </span>
                        {!readOnly && (
                            <span className="text-caption text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                                {labels.insert}
                            </span>
                        )}
                    </span>
                    {one.description && (
                        <span className="text-small text-muted-foreground">{one.description}</span>
                    )}
                </button>
            </li>
        ));

    const wrapId = `${hintId}-wrap`;
    const fullWrapId = `${hintId}-full-wrap`;

    return (
        <div
            data-slot="code-editor"
            className={cn('flex min-w-0 flex-col gap-1.5', props.className)}
        >
            <div
                {...focusRingField}
                className={cn(
                    'flex min-w-0 flex-col overflow-hidden rounded-box border border-control bg-background transition-[border-color,box-shadow] duration-150',
                    fieldFocusRing,
                    invalid && 'border-err focus-within:border-err',
                )}
            >
                {props.chrome && (
                    <div
                        role="toolbar"
                        aria-label={labels.toolbar}
                        className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface px-3 py-1"
                    >
                        <span className="text-small font-semibold text-foreground">
                            {languageLabel}
                        </span>
                        {props.insertables.length > 0 && !readOnly && (
                            <InsertPopover label={labels.insertValue}>
                                {(close) => insertList(() => inline.current, close)}
                            </InsertPopover>
                        )}
                        <span className="flex-1" />
                        {canFormat && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-7 px-2 text-small"
                                disabled={problems.length > 0}
                                onClick={() => format()}
                            >
                                <TextAlignStart aria-hidden="true" />
                                {labels.format}
                            </Button>
                        )}
                        <label
                            htmlFor={wrapId}
                            className="flex cursor-pointer items-center gap-2 text-small text-text-2"
                        >
                            <Switch
                                id={wrapId}
                                checked={wrap}
                                onChange={(event) => setWrap(event.target.checked)}
                            />
                            {labels.wrap}
                        </label>
                        {props.expandable && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-7 px-1.5"
                                aria-label={labels.expand}
                                title={labels.expand}
                                onClick={() => setOpen(true)}
                            >
                                <Maximize2 aria-hidden="true" />
                            </Button>
                        )}
                    </div>
                )}
                <CodeSurface
                    {...surface}
                    wrap={wrap}
                    contentAttributes={attributes}
                    onFormat={canFormat ? () => format() : null}
                    onView={(view) => {
                        inline.current = view;
                    }}
                    style={
                        {
                            '--code-min-height': props.minHeight ?? '8rem',
                            '--code-max-height': props.maxHeight ?? '32rem',
                        } as CSSProperties
                    }
                />
                {props.chrome && (
                    <StatusBar
                        id={statusId}
                        problem={problem}
                        count={problems.length}
                        readOnly={readOnly}
                        onFix={(one) => inline.current && applyFix(inline.current, one)}
                        left={props.footerNote ?? labels.lines(lineCount)}
                        right={[position, languageLabel, labels.spaces(tabSize)].join(' · ')}
                        labels={labels}
                    />
                )}
            </div>
            {props.chrome && props.hint && !readOnly && (
                <p
                    id={hintId}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-small text-muted-foreground"
                >
                    <span className="flex flex-wrap items-center gap-1">
                        <Key>Tab</Key> {labels.hintIndents} · <Key>Esc</Key> {labels.hintThen}{' '}
                        <Key>Tab</Key> {labels.hintLeaves}
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                        <Key>{IS_MAC ? '⌘F' : 'Ctrl F'}</Key> {labels.hintFind}
                        {canFormat && (
                            <>
                                {' '}
                                · <Key>{IS_MAC ? '⇧⌥F' : 'Shift Alt F'}</Key> {labels.hintFormat}
                            </>
                        )}
                    </span>
                </p>
            )}

            {props.expandable && props.chrome && (
                <Dialog open={open} onOpenChange={setOpen}>
                    <DialogContent
                        closeLabel={labels.close}
                        aria-describedby={undefined}
                        onEscapeKeyDown={(event) => {
                            const view = full.current;
                            if (view && searchPanelOpen(view.state)) {
                                event.preventDefault();
                                closeSearchPanel(view);
                                view.focus();
                            }
                        }}
                        onCloseAutoFocus={(event) => {
                            event.preventDefault();
                            inline.current?.focus();
                        }}
                        className="h-[calc(100dvh-2rem)] max-h-none max-w-[min(96rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0 [&>button[aria-label]]:hidden"
                    >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3">
                            <FileCode2
                                aria-hidden="true"
                                className="size-4 text-muted-foreground"
                            />
                            <DialogTitle className="font-mono text-body font-semibold">
                                {props.title ?? languageLabel}
                            </DialogTitle>
                            <span className="rounded-full bg-muted-bg px-2 text-small text-text-2">
                                {languageLabel}
                            </span>
                            {props.subtitle && (
                                <DialogDescription className="text-small">
                                    {props.subtitle}
                                </DialogDescription>
                            )}
                            <span className="flex-1" />
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => full.current && openSearchPanel(full.current)}
                            >
                                <Search aria-hidden="true" />
                                {labels.find}
                            </Button>
                            {canFormat && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={problems.length > 0}
                                    onClick={() => format(full.current)}
                                >
                                    <TextAlignStart aria-hidden="true" />
                                    {labels.format}
                                </Button>
                            )}
                            <label
                                htmlFor={fullWrapId}
                                className="flex cursor-pointer items-center gap-2 text-small text-text-2"
                            >
                                <Switch
                                    id={fullWrapId}
                                    checked={wrap}
                                    onChange={(event) => setWrap(event.target.checked)}
                                />
                                {labels.wrap}
                            </label>
                            <span aria-hidden="true" className="h-5 w-px bg-line" />
                            <DialogClose asChild>
                                <Button type="button">{labels.done}</Button>
                            </DialogClose>
                        </div>
                        <div className="flex min-h-0 flex-1">
                            <div className="flex min-w-0 flex-1 flex-col">
                                <CodeSurface
                                    {...surface}
                                    wrap={wrap}
                                    autoFocus
                                    contentAttributes={fullAttributes}
                                    onFormat={canFormat ? () => format(full.current) : null}
                                    onView={(view) => {
                                        full.current = view;
                                    }}
                                    className="min-h-0 flex-1 overflow-hidden"
                                />
                                <StatusBar
                                    id={`${statusId}-full`}
                                    problem={problem}
                                    count={problems.length}
                                    readOnly={readOnly}
                                    onFix={(one) => full.current && applyFix(full.current, one)}
                                    left={labels.lines(lineCount)}
                                    right={[position, languageLabel, labels.spaces(tabSize)].join(
                                        ' · ',
                                    )}
                                    labels={labels}
                                />
                            </div>
                            {(props.insertables.length > 0 || props.outputs.length > 0) && (
                                <aside className="hidden w-80 flex-none flex-col gap-6 overflow-y-auto border-l border-line bg-surface p-4 md:flex">
                                    {props.insertables.length > 0 && (
                                        <section className="flex flex-col gap-2">
                                            <h3 className="text-caption font-semibold tracking-[0.06em] text-text-2 uppercase">
                                                {labels.inputs}
                                            </h3>
                                            {!readOnly && (
                                                <p className="text-small text-muted-foreground">
                                                    {labels.inputsText}
                                                </p>
                                            )}
                                            <ul className="flex flex-col gap-1">
                                                {insertList(() => full.current)}
                                            </ul>
                                        </section>
                                    )}
                                    {props.outputs.length > 0 && (
                                        <section className="flex flex-col gap-2">
                                            <h3 className="text-caption font-semibold tracking-[0.06em] text-text-2 uppercase">
                                                {labels.outputs}
                                            </h3>
                                            {props.outputsText && (
                                                <p className="text-small text-muted-foreground">
                                                    {props.outputsText}
                                                </p>
                                            )}
                                            <dl className="flex flex-col gap-3 px-2">
                                                {props.outputs.map((one) => (
                                                    <div key={one.name}>
                                                        <dt className="flex items-baseline gap-1.5">
                                                            <span className="font-mono text-small font-semibold">
                                                                {one.name}
                                                            </span>
                                                            {one.type && (
                                                                <span className="text-caption text-muted-foreground">
                                                                    {one.type}
                                                                </span>
                                                            )}
                                                        </dt>
                                                        {one.description && (
                                                            <dd className="text-small text-muted-foreground">
                                                                {one.description}
                                                            </dd>
                                                        )}
                                                    </div>
                                                ))}
                                            </dl>
                                        </section>
                                    )}
                                    <p className="mt-auto text-small text-muted-foreground">
                                        {labels.fullscreenNote}
                                    </p>
                                </aside>
                            )}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}

/** "Insert value": a popover listing the values, each inserted at the cursor. */
function InsertPopover({
    label,
    children,
}: {
    readonly label: string;
    readonly children: (close: () => void) => ReactNode;
}) {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-7 border-info-line bg-info-bg px-2 text-small text-info-text hover:bg-info-bg"
                >
                    <Braces aria-hidden="true" />
                    {label}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" aria-label={label} className="w-80 p-1.5">
                <ul className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
                    {children(() => setOpen(false))}
                </ul>
            </PopoverContent>
        </Popover>
    );
}

/** The bar under the code: the problem with its fix, or `left`; then `right`. */
function StatusBar({
    id,
    problem,
    count,
    readOnly,
    onFix,
    left,
    right,
    labels,
}: {
    readonly id: string;
    readonly problem: CodeProblem | undefined;
    readonly count: number;
    readonly readOnly: boolean;
    readonly onFix: (problem: CodeProblem) => void;
    readonly left: ReactNode;
    readonly right: string;
    readonly labels: CodeEditorLabels;
}) {
    return (
        <div
            className={cn(
                'flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-0.5 border-t border-line bg-surface px-3 py-1 text-small text-muted-foreground',
                problem && 'border-err-line bg-err-bg',
            )}
        >
            <span
                id={id}
                role={problem ? 'status' : undefined}
                className="flex flex-wrap items-center gap-x-2"
            >
                {problem ? (
                    <>
                        <TriangleAlert aria-hidden="true" className="size-3.5 text-err-text" />
                        <span className="text-err-text">{labels.problems(count)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-err-text">
                            {labels.problemAt(problem.line, problem.message)}
                        </span>
                        {problem.fix && !readOnly && (
                            <Button
                                type="button"
                                variant="link"
                                className="text-small"
                                onClick={() => onFix(problem)}
                            >
                                {problem.fix.label}
                            </Button>
                        )}
                    </>
                ) : (
                    left
                )}
            </span>
            <span className="tabular-nums">{right}</span>
        </div>
    );
}
