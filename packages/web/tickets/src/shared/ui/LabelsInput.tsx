import { fieldFocusRing, focusRingField, focusRingInside } from '@landed/design-system';
import { MAX_TICKET_LABEL_LENGTH, MAX_TICKET_LABELS } from '@landed/contracts';
import { X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../i18n/tickets-messages';

export interface LabelsInputProps {
    readonly id?: string;
    readonly value: readonly string[];
    readonly onChange: (labels: string[]) => void;
    readonly describedBy?: string;
}

/**
 * Free-form labels as chips, in a box drawn like the design system's Input at its `md` size
 * (32px tall while it holds one row), so it lines up with an Input or a Select beside it: type one and press Enter or a comma to add it; each chip has a
 * button that removes it, and Backspace in the empty field removes the last one. A label is
 * kept once, without regard to case.
 */
export function LabelsInput({ id, value, onChange, describedBy }: LabelsInputProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const [typed, setTyped] = useState('');
    const add = (text: string) => {
        const label = text
            .replace(/[,\r\n]/g, ' ')
            .trim()
            .slice(0, MAX_TICKET_LABEL_LENGTH);
        setTyped('');
        if (label === '' || value.length >= MAX_TICKET_LABELS) return;
        if (value.some((one) => one.toLowerCase() === label.toLowerCase())) return;
        onChange([...value, label]);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            add(typed);
        } else if (event.key === 'Backspace' && typed === '' && value.length > 0) {
            onChange(value.slice(0, -1));
        }
    };
    return (
        <div
            {...focusRingField}
            className={`flex min-h-8 w-full flex-wrap items-center gap-1 rounded-ctl border border-control bg-background px-2 py-0.5 transition-[border-color] duration-150 ${fieldFocusRing}`}
        >
            {value.length > 0 && (
                <ul aria-label={t('newTicket.labelsAdded')} className="contents">
                    {value.map((label) => (
                        <li
                            key={label}
                            className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface ps-2 pe-0.5 text-small text-text-2"
                        >
                            {label}
                            <button
                                type="button"
                                className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-active-bg focus-visible:outline-2 focus-visible:outline-primary"
                                aria-label={t('newTicket.removeLabel', { label })}
                                onClick={() => onChange(value.filter((one) => one !== label))}
                            >
                                <X aria-hidden="true" className="size-3" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <input
                id={id}
                type="text"
                value={typed}
                autoComplete="off"
                maxLength={MAX_TICKET_LABEL_LENGTH}
                placeholder={value.length === 0 ? t('newTicket.labelsPlaceholder') : undefined}
                aria-describedby={describedBy}
                {...focusRingInside}
                className="h-[1.625rem] min-w-32 flex-1 bg-transparent px-1 text-body-lg outline-none placeholder:text-muted-foreground sm:text-body"
                onChange={(event) => {
                    const text = event.target.value;
                    if (text.includes(',')) add(text);
                    else setTyped(text);
                }}
                onKeyDown={onKeyDown}
                onBlur={() => add(typed)}
            />
        </div>
    );
}
