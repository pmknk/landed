import { Check } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface CheckboxProps extends Omit<ComponentProps<'input'>, 'type'> {
    /** The text next to the box; with it the box and the text are one `<label>`. */
    readonly label?: ReactNode;
    /** Small muted help text below the label, read as the checkbox's description. */
    readonly description?: ReactNode;
}

/**
 * A native `<input type="checkbox">` restyled with the Landed tokens: the browser keeps its
 * behaviour (Space, labels, forms) and there is no indeterminate state. The input is the
 * transparent 24 × 24 px hit area over the drawn 16 px box. Unchecked, the box has a
 * `control-border` edge; checked, a `primary` fill with an `on-primary` check mark;
 * `aria-invalid` turns the edge `err`. Keyboard focus puts the action ring on the box. In
 * forced colours the box is drawn in system colours (`CanvasText` edge, `Highlight` fill,
 * `HighlightText` mark) with the 3px outline on focus.
 */
export function Checkbox({ label, description, className, ...props }: CheckboxProps) {
    const generatedId = useId();
    const descriptionId = description ? `${props.id ?? generatedId}-description` : undefined;
    const describedBy =
        [props['aria-describedby'], descriptionId].filter(Boolean).join(' ') || undefined;

    const control = (
        <span
            data-slot="checkbox"
            className="relative inline-flex size-6 shrink-0 items-center justify-center"
        >
            <input
                type="checkbox"
                className={cn(
                    'peer absolute inset-0 m-0 size-6 cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed',
                    className,
                )}
                {...props}
                aria-describedby={describedBy}
            />
            <span
                aria-hidden="true"
                className={cn(
                    'pointer-events-none inline-flex size-4 items-center justify-center rounded-[4px] border border-control bg-background transition-[background-color,border-color] duration-200',
                    'peer-checked:border-primary peer-checked:bg-primary peer-checked:[&>svg]:scale-100',
                    'peer-aria-invalid:border-err peer-disabled:opacity-50',
                    'peer-focus-visible:shadow-focus',
                    'forced-colors:border-[color:CanvasText] forced-colors:bg-[color:Canvas] forced-colors:forced-color-adjust-none',
                    'forced-colors:peer-checked:bg-[color:Highlight]',
                    'forced-colors:peer-focus-visible:[outline-color:CanvasText] forced-colors:peer-focus-visible:[outline-offset:3px] forced-colors:peer-focus-visible:[outline-style:solid] forced-colors:peer-focus-visible:[outline-width:3px]',
                )}
            >
                <Check
                    aria-hidden="true"
                    className="size-3 scale-0 text-primary-foreground transition-transform duration-300 ease-[var(--spring)] forced-colors:text-[color:HighlightText]"
                    strokeWidth={3}
                />
            </span>
        </span>
    );

    if (label === undefined) return control;

    const row = (
        <label className="flex min-h-6 cursor-pointer items-start gap-2 text-body text-foreground has-disabled:cursor-not-allowed">
            {control}
            <span className="py-0.5">{label}</span>
        </label>
    );

    if (!description) return row;

    return (
        <div className="grid">
            {row}
            <p id={descriptionId} className="ps-8 text-small text-muted-foreground">
                {description}
            </p>
        </div>
    );
}
