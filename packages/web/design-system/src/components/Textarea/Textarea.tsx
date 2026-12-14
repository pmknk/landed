import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { controlFocusRing } from '../../lib/focus-ring';

/**
 * Input's multi-line sibling: the same `control-border` edge, rounded corners, focus ring
 * (on the textarea itself, so it follows the corners) and error state; read-only, it sits
 * on `surface`. `mono` is for code and Markdown.
 */
export const textareaVariants = cva(
    [
        'w-full min-w-0 rounded-ctl border border-control bg-background text-foreground placeholder:text-muted-foreground',
        'transition-[border-color] duration-150',
        controlFocusRing,
        'aria-invalid:border-err read-only:bg-surface',
        'disabled:cursor-not-allowed disabled:opacity-50',
    ],
    {
        variants: {
            textareaSize: { sm: 'px-2.5 py-1.5', md: 'px-3 py-2' },
            mono: { true: 'font-mono text-[0.8125rem] leading-5', false: '' },
        },
        compoundVariants: [
            { mono: false, textareaSize: 'sm', className: 'text-body-lg sm:text-small' },
            { mono: false, textareaSize: 'md', className: 'text-body-lg sm:text-body' },
        ],
        defaultVariants: { textareaSize: 'md', mono: false },
    },
);

export interface TextareaProps
    extends ComponentProps<'textarea'>,
        VariantProps<typeof textareaVariants> {}

/** A multi-line text control. */
export function Textarea({ className, textareaSize, mono, ...props }: TextareaProps) {
    return (
        <textarea
            data-slot="textarea"
            className={cn(textareaVariants({ textareaSize, mono }), className)}
            {...props}
        />
    );
}
