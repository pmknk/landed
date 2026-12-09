import { ChevronDown, ChevronUp } from 'lucide-react';
import { useId, useState, type ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { CopyButton } from '../CopyButton/CopyButton';
import { HtmlTokenType, tokenizeHtml, type HtmlToken } from './tokenize-html';

/** The one language CodeBlock highlights; any other is shown as plain text. */
const HIGHLIGHTED_LANGUAGE = 'html';

/** The colour of each kind of token, drawn on the `surface` background. */
const TOKEN_COLOUR: Record<HtmlTokenType, string> = {
    [HtmlTokenType.Tag]: 'text-link',
    [HtmlTokenType.AttrName]: 'text-warn',
    [HtmlTokenType.AttrValue]: 'text-ok',
    [HtmlTokenType.Comment]: 'text-muted-foreground',
    [HtmlTokenType.Text]: 'text-foreground',
};

const defaultMarkedLineLabel = (line: number) => `Line ${line} is marked`;
const defaultExpandLabel = (lines: number) => `Show all ${lines} lines`;
const DEFAULT_COLLAPSE_LABEL = 'Show fewer lines';
/** The fewest lines `collapsedLines` hides; a code with fewer more lines shows whole. */
const MIN_HIDDEN_LINES = 3;

export interface CodeBlockProps extends Omit<ComponentProps<'figure'>, 'children'> {
    /** The code, shown as text only: never parsed as HTML. */
    readonly code: string;
    /** `html` splits the code into coloured tokens; it also names the block without a `label`. */
    readonly language?: string;
    /** The caption, which names the block and describes its Copy button. */
    readonly label?: string;
    /** Shows each line's number, neither read nor copied. */
    readonly lineNumbers?: boolean;
    /** The number of the first line; 1 by default. */
    readonly firstLine?: number;
    /** The number (from `firstLine`) of the line to mark; out of range, nothing is marked. */
    readonly markedLine?: number;
    /** What the header says about the marked line; "Line 13 is marked" by default. */
    readonly markedLineLabel?: (line: number) => string;
    /** Shows a Copy button for the code; `true` by default. */
    readonly copyable?: boolean;
    readonly copyLabel?: string;
    readonly copiedLabel?: string;
    readonly copyFailedLabel?: string;
    /**
     * With at least 3 lines more than this, only the first ones show until "Show all <n> lines" opens the
     * rest; "Show fewer lines" closes them again. Copy always copies the whole code.
     */
    readonly collapsedLines?: number;
    /** The button that shows every line; "Show all <n> lines" by default. */
    readonly expandLabel?: (lines: number) => string;
    /** The button that shows the first lines again; "Show fewer lines" by default. */
    readonly collapseLabel?: string;
}

/** The code, line by line: a plain-text line, or a line of tokens. */
type CodeLine = string | readonly HtmlToken[];

/** Cuts tokens at their line breaks, so each line holds whole tokens and no break. */
function tokenLines(tokens: readonly HtmlToken[]): HtmlToken[][] {
    const lines: HtmlToken[][] = [[]];
    for (const { type, text } of tokens) {
        text.split('\n').forEach((part, index) => {
            if (index > 0) lines.push([]);
            if (part) lines.at(-1)?.push({ type, text: part });
        });
    }
    return lines;
}

function LineContent({ line }: { readonly line: CodeLine }) {
    if (typeof line === 'string') return line;
    return line.map((token, index) => (
        <span key={index} className={cn(`token-${token.type}`, TOKEN_COLOUR[token.type])}>
            {token.text}
        </span>
    ));
}

/**
 * A `<figure>` named by its caption (`label`, else `language`) holding the code in
 * `<pre><code>`, left-to-right and not translated. The code is text only; with
 * `language="html"` it is split by `tokenizeHtml` into coloured token spans. Long lines wrap
 * (no sideways scrolling, so nothing but the Copy button takes focus). Line numbers are
 * `aria-hidden` and unselectable, and the line breaks between lines are text, so the code's
 * text is exactly `code`. The marked line is a `<mark>` (a `warn` start edge on `muted-bg`)
 * that the header also states in words. With `collapsedLines`, a longer code shows its first lines
 * and a button below (`aria-expanded`, controlling the code) shows or hides the rest.
 */
export function CodeBlock({
    code,
    language,
    label,
    lineNumbers = false,
    firstLine = 1,
    markedLine,
    markedLineLabel = defaultMarkedLineLabel,
    copyable = true,
    copyLabel,
    copiedLabel,
    copyFailedLabel,
    collapsedLines,
    expandLabel = defaultExpandLabel,
    collapseLabel = DEFAULT_COLLAPSE_LABEL,
    className,
    ...props
}: CodeBlockProps) {
    const captionId = useId();
    const codeId = useId();
    const [expanded, setExpanded] = useState(false);
    const lines: readonly CodeLine[] =
        language === HIGHLIGHTED_LANGUAGE ? tokenLines(tokenizeHtml(code)) : code.split('\n');
    const lastLine = firstLine + lines.length - 1;
    // Folding away fewer than 3 lines saves nothing, so a code that close to the limit shows whole.
    const collapsible =
        collapsedLines !== undefined && lines.length >= collapsedLines + MIN_HIDDEN_LINES;
    const shownLines = collapsible && !expanded ? lines.slice(0, collapsedLines) : lines;
    const marked =
        markedLine !== undefined && markedLine >= firstLine && markedLine <= lastLine
            ? markedLine
            : undefined;

    return (
        <figure
            aria-labelledby={captionId}
            className={cn(
                'm-0 flex flex-col overflow-hidden rounded-box border border-line bg-surface',
                className,
            )}
            {...props}
        >
            <figcaption className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-muted-bg px-3 py-1">
                <span
                    id={captionId}
                    className="min-w-0 text-mono-sm text-muted-foreground wrap-anywhere"
                >
                    {label ?? language}
                </span>
                {marked !== undefined && (
                    <span className="text-small text-foreground">{markedLineLabel(marked)}</span>
                )}
                {copyable && (
                    <CopyButton
                        text={code}
                        aria-describedby={captionId}
                        label={copyLabel}
                        copiedLabel={copiedLabel}
                        failedLabel={copyFailedLabel}
                        className="ms-auto"
                    />
                )}
            </figcaption>
            <pre
                id={codeId}
                className="m-0 flex-1 bg-surface p-3 whitespace-pre-wrap wrap-anywhere"
            >
                <code dir="ltr" translate="no" className="text-mono-sm text-foreground">
                    {shownLines.map((line, index) => {
                        const number = firstLine + index;
                        const content = (
                            <>
                                {lineNumbers && (
                                    <span
                                        aria-hidden="true"
                                        className="me-3 inline-block min-w-6 text-end text-muted-foreground select-none"
                                    >
                                        {number}
                                    </span>
                                )}
                                <LineContent line={line} />
                                {index < shownLines.length - 1 && '\n'}
                            </>
                        );
                        return number === marked ? (
                            <mark
                                key={number}
                                className="border-s-2 border-warn bg-muted-bg text-foreground"
                            >
                                {content}
                            </mark>
                        ) : (
                            <span key={number}>{content}</span>
                        );
                    })}
                </code>
            </pre>
            {collapsible && (
                <div className="border-t border-line bg-surface px-3 py-1">
                    <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={codeId}
                        onClick={() => setExpanded(!expanded)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-ctl px-1 text-small text-link hover:underline focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                    >
                        {expanded ? (
                            <ChevronUp aria-hidden="true" className="size-4" />
                        ) : (
                            <ChevronDown aria-hidden="true" className="size-4" />
                        )}
                        {expanded ? collapseLabel : expandLabel(lines.length)}
                    </button>
                </div>
            )}
        </figure>
    );
}
