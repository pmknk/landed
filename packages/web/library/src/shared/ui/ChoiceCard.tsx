import { Badge } from '@landed/design-system';
import type { LucideIcon } from 'lucide-react';

export interface ChoiceCardProps {
    /** The radios' shared name. */
    readonly name: string;
    readonly value: string;
    readonly checked: boolean;
    readonly onChoose: (value: string) => void;
    readonly icon: LucideIcon;
    /** The tile's colours, e.g. `bg-info-bg text-info-text`. */
    readonly tone?: string;
    readonly title: string;
    readonly text: string;
    /** Shown on a choice that is not there yet ("Soon"); it cannot be chosen. */
    readonly soonLabel?: string;
}

/**
 * One "Start from" choice of a New dialog: a native radio drawn as a card with an icon, a name
 * and what it does; the chosen card has the accent edge. A choice that is not there yet is
 * disabled and says so.
 */
export function ChoiceCard({
    name,
    value,
    checked,
    onChoose,
    icon: Icon,
    tone = 'bg-muted-bg text-text-2',
    title,
    text,
    soonLabel,
}: ChoiceCardProps) {
    const disabled = soonLabel !== undefined;
    return (
        <label
            className={`relative flex cursor-pointer gap-3 rounded-box border px-3.5 py-3 transition-[border-color,box-shadow] duration-150 has-focus-visible:shadow-focus has-disabled:cursor-not-allowed has-disabled:opacity-60 ${
                checked
                    ? 'border-indicator shadow-[0_0_0_1px_var(--indicator)]'
                    : 'border-line hover:border-line-3'
            }`}
        >
            <input
                type="radio"
                className="sr-only"
                name={name}
                value={value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChoose(value)}
            />
            <span
                aria-hidden="true"
                className={`inline-flex size-8 flex-none items-center justify-center rounded-[9px] ${tone}`}
            >
                <Icon className="size-4" strokeWidth={1.9} />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                    {title}
                    {soonLabel && <Badge>{soonLabel}</Badge>}
                </span>
                <span className="text-small text-muted-foreground">{text}</span>
            </span>
        </label>
    );
}
