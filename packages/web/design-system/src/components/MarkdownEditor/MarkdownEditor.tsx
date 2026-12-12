import {
    useId,
    useRef,
    useState,
    type ComponentProps,
    type KeyboardEvent,
    type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';
import { Markdown } from '../Markdown/Markdown';
import { CodeEditor } from '../CodeEditor/CodeEditor';
import type { CodeEditorLabels } from '../CodeEditor/code-language';

// A Markdown text field with Write, Preview and Split (side by side when the field is wide, one above
// the other on narrow ones). The three are tabs (the WAI-ARIA tabs pattern: arrow keys, Home
// and End move and choose; Tab goes on to the panel). The mode last chosen is remembered per
// kind of field in localStorage.

export const MarkdownMode = { Write: 'write', Preview: 'preview', Split: 'split' } as const;
export type MarkdownMode = (typeof MarkdownMode)[keyof typeof MarkdownMode];

const MODES: readonly MarkdownMode[] = [
    MarkdownMode.Write,
    MarkdownMode.Preview,
    MarkdownMode.Split,
];
const STORAGE_PREFIX = 'landed.markdown-mode.';

/** The textarea's look: the design system's input edge, focus and error states, mono type. */
const TEXTAREA =
    'w-full min-w-0 rounded-ctl border border-control bg-background px-3 py-2 font-mono text-[0.8125rem] leading-5 text-foreground placeholder:text-muted-foreground transition-[border-color] duration-150 focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent aria-invalid:border-err read-only:bg-surface';

/** The words of the tabs and the empty preview. */
export interface MarkdownEditorLabels {
    readonly write: string;
    readonly preview: string;
    readonly split: string;
    /** What the tab row is called ("Instructions view"). */
    readonly modes: string;
    /** The preview of an empty text ("Nothing to preview"). */
    readonly empty: string;
    readonly frontmatter?: string;
}

const DEFAULT_LABELS: MarkdownEditorLabels = {
    write: 'Write',
    preview: 'Preview',
    split: 'Split',
    modes: 'Editor view',
    empty: 'Nothing to preview',
};

/** The mode remembered for a kind of field, read safely (private mode, no storage). */
function storedMode(kind: string): MarkdownMode | null {
    try {
        const value = window.localStorage.getItem(`${STORAGE_PREFIX}${kind}`);
        return MODES.find((mode) => mode === value) ?? null;
    } catch {
        return null;
    }
}

function storeMode(kind: string, mode: MarkdownMode): void {
    try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${kind}`, mode);
    } catch {
        // Not remembered: the mode still applies here.
    }
}

export interface MarkdownEditorProps
    extends Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'children'> {
    /**
     * An action for the field, such as "Help me write", at the end of the tab row so it sits
     * right above the text. A `Field` puts its `labelAction` here.
     */
    readonly fieldAction?: ReactNode;
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    /** The kind of field (`skill-body`, `agent-instructions`): its mode is remembered per kind. */
    readonly kind: string;
    readonly labels?: Partial<MarkdownEditorLabels>;
    /** Shows a YAML frontmatter as a table in the preview. */
    readonly frontmatter?: boolean;
    /** What the preview renders instead of `value`, e.g. SKILL.md with its frontmatter. */
    readonly previewValue?: string;
    /** The mode before one was chosen for this kind. */
    readonly defaultMode?: MarkdownMode;
    /** Classes of the textarea. */
    readonly textareaClassName?: string;
    /**
     * `code` writes in the code editor (line numbers, Markdown and front matter highlighted,
     * full screen) instead of a plain textarea: for instructions and skill files, not prose.
     */
    readonly editor?: 'textarea' | 'code';
    /** The code editor's words, when `editor` is `code`. */
    readonly codeLabels?: Partial<CodeEditorLabels>;
    /** The full-screen code editor's title, e.g. "SKILL.md". */
    readonly codeTitle?: string;
}

/**
 * A Markdown field: the tab row (Write, Preview, Split), then the textarea and/or the rendered
 * preview. The textarea gets the `id` and ARIA wiring a `Field` gives it, so its label names
 * it; it stays in the page (hidden) in Preview.
 */
export function MarkdownEditor({
    value,
    onValueChange,
    kind,
    labels: labelsProp,
    frontmatter = false,
    previewValue,
    defaultMode = MarkdownMode.Write,
    className,
    textareaClassName,
    rows = 10,
    fieldAction,
    editor = 'textarea',
    codeLabels,
    codeTitle,
    ...textareaProps
}: MarkdownEditorProps) {
    const labels = { ...DEFAULT_LABELS, ...labelsProp };
    const [mode, setModeState] = useState<MarkdownMode>(() => storedMode(kind) ?? defaultMode);
    const tabs = useRef<(HTMLButtonElement | null)[]>([]);
    const baseId = useId();
    const tabId = (one: MarkdownMode) => `${baseId}-tab-${one}`;
    const panelId = `${baseId}-panel`;

    function choose(next: MarkdownMode, focus = false): void {
        setModeState(next);
        storeMode(kind, next);
        if (focus) tabs.current[MODES.indexOf(next)]?.focus();
    }

    function onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
        const at = MODES.indexOf(mode);
        const last = MODES.length - 1;
        const to =
            event.key === 'ArrowRight'
                ? at === last
                    ? 0
                    : at + 1
                : event.key === 'ArrowLeft'
                  ? at === 0
                      ? last
                      : at - 1
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? last
                      : null;
        if (to === null) return;
        event.preventDefault();
        const next = MODES[to];
        if (next !== undefined) choose(next, true);
    }

    const showWrite = mode !== MarkdownMode.Preview;
    const showPreview = mode !== MarkdownMode.Write;
    const split = mode === MarkdownMode.Split;

    return (
        <div
            data-slot="markdown-editor"
            className={cn('@container flex min-w-0 flex-col gap-2', className)}
        >
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
                <div
                    role="tablist"
                    aria-label={labels.modes}
                    className="inline-flex self-start rounded-ctl border border-line bg-surface p-0.5"
                >
                    {MODES.map((one, index) => (
                        <button
                            key={one}
                            ref={(element) => {
                                tabs.current[index] = element;
                            }}
                            id={tabId(one)}
                            type="button"
                            role="tab"
                            aria-selected={mode === one}
                            aria-controls={panelId}
                            tabIndex={mode === one ? 0 : -1}
                            onClick={() => choose(one)}
                            onKeyDown={onKeyDown}
                            className={cn(
                                'rounded-[5px] px-2.5 py-0.5 text-small font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground',
                                'focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent',
                                mode === one &&
                                    'bg-background text-foreground shadow-[0_0_0_1px_var(--line)]',
                            )}
                        >
                            {labels[one]}
                        </button>
                    ))}
                </div>
                {fieldAction}
            </div>
            <div
                id={panelId}
                role="tabpanel"
                aria-labelledby={tabId(mode)}
                tabIndex={mode === MarkdownMode.Preview ? 0 : undefined}
                className={cn('grid min-w-0 gap-3', split && '@min-[46rem]:grid-cols-2')}
            >
                {editor === 'code' ? (
                    <div hidden={!showWrite} className="min-w-0">
                        <CodeEditor
                            value={value}
                            onValueChange={textareaProps.readOnly ? undefined : onValueChange}
                            language="markdown"
                            frontmatter={frontmatter}
                            languageLabel={
                                frontmatter && value.startsWith('---')
                                    ? `${codeLabels?.languages?.markdown ?? 'Markdown'} + YAML`
                                    : undefined
                            }
                            id={textareaProps.id}
                            aria-label={textareaProps['aria-label']}
                            aria-describedby={textareaProps['aria-describedby']}
                            aria-invalid={
                                textareaProps['aria-invalid'] === true ||
                                textareaProps['aria-invalid'] === 'true'
                            }
                            required={textareaProps.required}
                            placeholder={textareaProps.placeholder}
                            minHeight={`${Number(rows) * 1.25 + 0.75}rem`}
                            maxHeight={split ? '40rem' : '36rem'}
                            labels={codeLabels}
                            title={codeTitle}
                            className={textareaClassName}
                        />
                    </div>
                ) : (
                    <textarea
                        rows={rows}
                        value={value}
                        hidden={!showWrite}
                        spellCheck={false}
                        onChange={(event) => onValueChange(event.target.value)}
                        className={cn(TEXTAREA, textareaClassName)}
                        {...textareaProps}
                    />
                )}
                {showPreview && (
                    <div
                        className={cn(
                            'min-w-0 overflow-auto rounded-ctl border border-line bg-background px-4 py-3',
                            split && 'max-h-[40rem]',
                        )}
                        style={{ minHeight: `${rows * 1.25}rem` }}
                    >
                        {(previewValue ?? value).trim() === '' ? (
                            <p className="text-muted-foreground">{labels.empty}</p>
                        ) : (
                            <Markdown
                                frontmatter={frontmatter}
                                frontmatterLabel={labels.frontmatter}
                            >
                                {previewValue ?? value}
                            </Markdown>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

/** Tells `Field` to put its `labelAction` in the tab row, next to the text, not by the label. */
MarkdownEditor.placesFieldAction = true;
