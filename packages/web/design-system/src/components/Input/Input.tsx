import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/**
 * shadcn's input, restyled with the Landed tokens: a `control-border` edge and a muted
 * placeholder (both `err` when `aria-invalid="true"`) and, on keyboard focus, the control edge (`indicator` border plus
 * `focus-ring-control`). Autofilled, it keeps its own background, painted as an inset shadow
 * that the focus ring joins. Text is 16px from `md` up, so mobile Safari does not zoom.
 */
export const inputVariants = cva(
    [
        'w-full min-w-0 rounded-ctl border border-control bg-background text-foreground placeholder:text-muted-foreground',
        'transition-[border-color] duration-150',
        'focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent',
        'autofill:shadow-autofill autofill:focus-visible:shadow-autofill-focus-control',
        'aria-invalid:border-err aria-invalid:placeholder:text-err',
        'disabled:cursor-not-allowed disabled:opacity-50',
    ],
    {
        variants: {
            inputSize: {
                sm: 'h-7 px-2.5 text-body-lg sm:text-small',
                md: 'h-8 px-3 text-body-lg sm:text-body',
                lg: 'h-10 px-3 text-body-lg sm:text-body',
            },
        },
        defaultVariants: { inputSize: 'md' },
    },
);

export interface InputProps extends ComponentProps<'input'>, VariantProps<typeof inputVariants> {}

/** A single-line text control; paste, `autoComplete` and `inputMode` are left to the caller. */
export function Input({ className, type = 'text', inputSize, ...props }: InputProps) {
    return (
        <input
            data-slot="input"
            type={type}
            className={cn(inputVariants({ inputSize }), className)}
            {...props}
        />
    );
}
