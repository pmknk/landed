import { CircleAlert } from 'lucide-react';
import { cloneElement, useId, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Label } from '../Label/Label';

/** The props Field sets on its control. */
interface FieldControlProps {
    fieldAction?: ReactNode;
    id?: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean | 'true' | 'false';
    required?: boolean;
}

export interface FieldProps extends Omit<ComponentProps<'div'>, 'children'> {
    readonly label: ReactNode;
    /** Small muted help text, read as the control's description. */
    readonly description?: ReactNode;
    /** Shown below the control and read as its description; marks the control invalid. */
    readonly error?: ReactNode;
    readonly required?: boolean;
    /** The word in the label's required marker (ADR 0007). */
    readonly requiredLabel?: string;
    /** The control's id; else the control's own `id`, else a generated one. Not the root's id. */
    readonly id?: string;
    /** E.g. a "Forgot password?" link, on the label's row and outside the `<label>`. */
    readonly labelAction?: ReactNode;
    // A control that sets `placesFieldAction` (a Markdown field, whose tab row comes between
    // the label and the text) gets `labelAction` as its `fieldAction` instead, so the action
    // stays by the text.
    /**
     * Hides the label row visually but keeps it as the control's name, for a control whose
     * meaning the surrounding group already shows (e.g. numbered rows under one legend).
     */
    readonly labelHidden?: boolean;
    /** Exactly one control, which receives the id and the ARIA wiring. */
    readonly children: ReactElement<FieldControlProps>;
}

/**
 * A label, one control, an optional description and error. The control gets the id the
 * label points at, `aria-describedby` (its own first, then the description, then the error),
 * `aria-invalid` while there is an error, and `required`. While there is an error the label
 * text is `err` too (an Input's placeholder follows `aria-invalid`); the required marker
 * stays muted.
 */
export function Field({
    label,
    description,
    error,
    required = false,
    requiredLabel,
    id,
    labelAction,
    labelHidden = false,
    className,
    children,
    ...props
}: FieldProps) {
    const generatedId = useId();
    // The Field's id, else the one the control already has, else a generated one.
    const controlId = id ?? children.props.id ?? generatedId;
    const descriptionId = description ? `${controlId}-description` : undefined;
    const errorId = error ? `${controlId}-error` : undefined;
    const actionInControl =
        labelAction !== undefined &&
        typeof children.type !== 'string' &&
        (children.type as { placesFieldAction?: boolean }).placesFieldAction === true;
    const describedBy =
        [children.props['aria-describedby'], descriptionId, errorId].filter(Boolean).join(' ') ||
        undefined;

    return (
        <div data-slot="field" className={cn('grid gap-1.5', className)} {...props}>
            {/* The label action wraps below the label on narrow widths. */}
            <div
                className={cn(
                    'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1',
                    labelHidden && 'sr-only',
                )}
            >
                <Label
                    htmlFor={controlId}
                    required={required}
                    requiredLabel={requiredLabel}
                    className={error ? 'text-err' : undefined}
                >
                    {label}
                </Label>
                {!actionInControl && labelAction}
            </div>
            {cloneElement(children, {
                id: controlId,
                'aria-describedby': describedBy,
                ...(error ? { 'aria-invalid': true } : {}),
                ...(required ? { required: true } : {}),
                ...(actionInControl ? { fieldAction: labelAction } : {}),
            })}
            {description && (
                <p id={descriptionId} className="text-small text-muted-foreground">
                    {description}
                </p>
            )}
            {error && (
                <p
                    id={errorId}
                    className="m-rise flex items-start gap-1.5 text-small text-err-text"
                >
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    <span>{error}</span>
                </p>
            )}
        </div>
    );
}
