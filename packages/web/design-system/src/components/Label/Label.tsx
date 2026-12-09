import { Label as LabelPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export interface LabelProps extends ComponentProps<typeof LabelPrimitive.Root> {
    /** Shows "(required)" after the text; the control's own `required` carries the meaning. */
    readonly required?: boolean;
    /** The word in the marker (ADR 0007); "required" by default. */
    readonly requiredLabel?: string;
}

/**
 * shadcn's label (Radix Label) in the `label` type step. The required marker is muted and
 * `aria-hidden`, so the control's name stays the label text.
 */
export function Label({
    className,
    required = false,
    requiredLabel = 'required',
    children,
    ...props
}: LabelProps) {
    return (
        <LabelPrimitive.Root
            data-slot="label"
            className={cn(
                'inline-flex flex-wrap items-baseline gap-x-1 text-label text-foreground',
                className,
            )}
            {...props}
        >
            {children}
            {required && (
                <span aria-hidden="true" className="font-normal text-muted-foreground">
                    ({requiredLabel})
                </span>
            )}
        </LabelPrimitive.Root>
    );
}
