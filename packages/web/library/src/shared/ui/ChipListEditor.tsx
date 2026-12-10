import { Button, Input } from '@landed/design-system';
import { Plus, X } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { z } from 'zod';

export interface ChipListEditorProps {
    /** What the list is, for the list and its new-entry field ("Commands"). */
    readonly label: string;
    readonly items: readonly string[];
    readonly onChange: (items: string[]) => void;
    /** Checks (and normalises) one new entry. */
    readonly schema: z.ZodType<string, string>;
    /** "Add command". */
    readonly addLabel: string;
    /** The new-entry field's name ("New command"). */
    readonly newLabel: string;
    /** Closes the new-entry field ("Cancel"). */
    readonly cancelLabel: string;
    /** The remove button's name for one entry. */
    readonly removeLabel: (item: string) => string;
    /** The message for a refused entry, by its zod issue code. */
    readonly issueMessage: (code: string) => string;
    /** Shown instead of the list when it is empty. */
    readonly emptyText?: string;
    readonly readOnly?: boolean;
    readonly placeholder?: string;
    /** An error from the last save, for the whole list. */
    readonly error?: string;
}

/**
 * A short list of one-line entries (commands, sites) as mono chips, each with a remove button,
 * and "+ Add …", which opens a field: Enter adds the entry once it passes the schema, Escape
 * closes it. A refused entry says why under the field. Focus stays in the list as it changes.
 */
export function ChipListEditor({
    label,
    items,
    onChange,
    schema,
    addLabel,
    newLabel,
    cancelLabel,
    removeLabel,
    issueMessage,
    emptyText,
    readOnly = false,
    placeholder,
    error,
}: ChipListEditorProps) {
    const listId = useId();
    const errorId = useId();
    const [adding, setAdding] = useState(false);
    const [value, setValue] = useState('');
    const [refusal, setRefusal] = useState<string | null>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    function add(): void {
        const parsed = schema.safeParse(value);
        if (!parsed.success) {
            setRefusal(issueMessage(parsed.error.issues[0]?.code ?? 'custom'));
            return;
        }
        if (!items.includes(parsed.data)) onChange([...items, parsed.data]);
        setValue('');
        setRefusal(null);
        inputRef.current?.focus();
    }

    function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
        if (event.key === 'Enter') {
            event.preventDefault();
            add();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            close();
        }
    }

    function close(): void {
        setAdding(false);
        setValue('');
        setRefusal(null);
        requestAnimationFrame(() => addRef.current?.focus());
    }

    function remove(index: number): void {
        onChange(items.filter((_, at) => at !== index));
        // Focus moves to the next chip's remove button, or to "Add".
        requestAnimationFrame(() => {
            const buttons = document.querySelectorAll<HTMLButtonElement>(
                `[data-chips="${CSS.escape(listId)}"] button[data-remove]`,
            );
            (buttons[Math.min(index, buttons.length - 1)] ?? addRef.current)?.focus();
        });
    }

    const message = refusal ?? error;

    return (
        <div className="flex flex-col gap-2">
            {items.length > 0 ? (
                <ul
                    aria-label={label}
                    data-chips={listId}
                    className="flex flex-wrap items-center gap-1.5"
                >
                    {items.map((item, index) => (
                        <li
                            key={item}
                            className="inline-flex min-h-7 items-center gap-1 rounded-[6px] bg-muted-bg ps-2 pe-1 font-mono text-mono-sm text-foreground"
                        >
                            <span className="[overflow-wrap:anywhere]">{item}</span>
                            {!readOnly && (
                                <button
                                    type="button"
                                    data-remove=""
                                    aria-label={removeLabel(item)}
                                    onClick={() => remove(index)}
                                    className="inline-flex size-5 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-line hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            )}
                        </li>
                    ))}
                </ul>
            ) : (
                emptyText && <p className="text-small text-muted-foreground">{emptyText}</p>
            )}
            {!readOnly &&
                (adding ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <Input
                            ref={inputRef}
                            aria-label={newLabel}
                            aria-invalid={refusal ? true : undefined}
                            aria-describedby={message ? errorId : undefined}
                            value={value}
                            placeholder={placeholder}
                            autoComplete="off"
                            spellCheck={false}
                            className="max-w-72 font-mono"
                            onChange={(event) => {
                                setValue(event.target.value);
                                setRefusal(null);
                            }}
                            onKeyDown={onKeyDown}
                            // Opened by "Add": the person asked for this field.
                            autoFocus
                        />
                        <Button type="button" variant="secondary" size="sm" onClick={add}>
                            {addLabel}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={close}>
                            {cancelLabel}
                        </Button>
                    </div>
                ) : (
                    <div>
                        <Button
                            ref={addRef}
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="border border-dashed border-line-3 text-muted-foreground"
                            onClick={() => setAdding(true)}
                        >
                            <Plus aria-hidden="true" className="size-3.5!" />
                            {addLabel}
                        </Button>
                    </div>
                ))}
            {message && (
                <p id={errorId} role="alert" className="text-small text-err-text">
                    {message}
                </p>
            )}
        </div>
    );
}
