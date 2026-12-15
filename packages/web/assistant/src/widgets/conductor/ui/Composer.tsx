import { ArrowUp, Compass } from 'lucide-react';
import { useId, useState } from 'react';
import { cx } from '../../../shared/lib/cx';
import { Kbd } from './Kbd';

export interface ComposerProps {
    readonly placeholder: string;
    readonly hint: string;
    readonly chips: readonly { label: string; text: string }[];
    readonly busy: boolean;
    readonly onSend: (text: string) => void;
}

/**
 * The bottom composer: steers and notes for the Planner (any language), with quick chips for
 * the common ones. ⌘K opens the command palette from anywhere.
 */
export function Composer({ placeholder, hint, chips, busy, onSend }: ComposerProps) {
    const [text, setText] = useState('');
    const id = useId();
    const send = (value: string) => {
        if (value.trim() === '' || busy) return;
        onSend(value.trim());
        setText('');
    };
    return (
        <div className="flex flex-col gap-2">
            {chips.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                    {chips.map((chip) => (
                        <button
                            key={chip.label}
                            type="button"
                            onClick={() => send(chip.text)}
                            className="inline-flex h-7 items-center rounded-full border border-line-2 bg-background px-3 text-body text-text-2 hover:border-line-3 hover:text-foreground"
                        >
                            {chip.label}
                        </button>
                    ))}
                </div>
            ) : null}
            <form
                className="flex items-center gap-3 rounded-[14px] border border-line-2 bg-background py-2 ps-4 pe-2 shadow-[0_8px_24px_-18px_rgba(0,0,0,0.4)] focus-within:border-primary"
                onSubmit={(event) => {
                    event.preventDefault();
                    send(text);
                }}
            >
                <Compass aria-hidden="true" className="size-4 shrink-0 text-tile-4-text" />
                <label htmlFor={id} className="sr-only">
                    {placeholder}
                </label>
                <input
                    id={id}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    placeholder={placeholder}
                    className="h-9 min-w-0 flex-1 bg-transparent text-body-lg outline-none placeholder:text-faint"
                />
                <span className="hidden items-center gap-1 sm:flex">
                    <Kbd>⌘</Kbd>
                    <Kbd>K</Kbd>
                </span>
                <button
                    type="submit"
                    aria-label="Send"
                    disabled={busy || text.trim() === ''}
                    className={cx(
                        'inline-flex size-9 items-center justify-center rounded-[10px]',
                        text.trim() === ''
                            ? 'bg-muted-bg text-faint'
                            : 'bg-primary text-primary-foreground',
                    )}
                >
                    <ArrowUp aria-hidden="true" className="size-4" />
                </button>
            </form>
            <p className="text-center text-small text-faint">{hint}</p>
        </div>
    );
}
