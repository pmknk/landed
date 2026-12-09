import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../Button/Button';

/** How long the button says "Copied" before it says "Copy" again. */
const COPIED_DURATION_MS = 2000;

/** The outcome of the last press, which the button and its status region show. */
const CopyOutcome = { None: 'none', Copied: 'copied', Failed: 'failed' } as const;
type CopyOutcome = (typeof CopyOutcome)[keyof typeof CopyOutcome];

export interface CopyButtonProps extends Omit<ComponentProps<'button'>, 'children' | 'type'> {
    /** What a press puts on the clipboard. */
    readonly text: string;
    /** The button's word; "Copy" by default. */
    readonly label?: string;
    /** The word and the status message after a copy; "Copied" by default. */
    readonly copiedLabel?: string;
    /** The status message when the clipboard refuses or is missing; "Couldn't copy" by default. */
    readonly failedLabel?: string;
}

/** Rejects when the page may not write (NotAllowedError) or is no secure context (no clipboard). */
async function writeToClipboard(text: string): Promise<void> {
    if (!navigator.clipboard) throw new Error('The clipboard is not available.');
    await navigator.clipboard.writeText(text);
}

/**
 * A small ghost Button that writes `text` to the clipboard. It says the outcome in its own
 * polite status region, a sibling outside the button so the region is not part of its name:
 * "Copied" (the button also shows the word with a check for 2 s) or "Couldn't copy", with the
 * word left at "Copy". Every press empties the region first, so a repeated outcome is
 * announced again. The icons swap without motion.
 */
export function CopyButton({
    text,
    label = 'Copy',
    copiedLabel = 'Copied',
    failedLabel = "Couldn't copy",
    onClick,
    ...props
}: CopyButtonProps) {
    const [outcome, setOutcome] = useState<CopyOutcome>(CopyOutcome.None);
    const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(resetTimer.current), []);

    async function copy() {
        clearTimeout(resetTimer.current);
        // Emptied in the DOM before the outcome is written, so the region announces it anew.
        flushSync(() => setOutcome(CopyOutcome.None));
        try {
            await writeToClipboard(text);
        } catch {
            setOutcome(CopyOutcome.Failed);
            return;
        }
        setOutcome(CopyOutcome.Copied);
        resetTimer.current = setTimeout(() => setOutcome(CopyOutcome.None), COPIED_DURATION_MS);
    }

    const copied = outcome === CopyOutcome.Copied;
    const statusText: Record<CopyOutcome, string> = {
        [CopyOutcome.None]: '',
        [CopyOutcome.Copied]: copiedLabel,
        [CopyOutcome.Failed]: failedLabel,
    };

    return (
        <>
            <Button
                variant="ghost"
                size="sm"
                {...props}
                type="button"
                onClick={(event) => {
                    onClick?.(event);
                    void copy();
                }}
            >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? copiedLabel : label}
            </Button>
            <span role="status" className="sr-only">
                {statusText[outcome]}
            </span>
        </>
    );
}
