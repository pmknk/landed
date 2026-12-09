import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn';

/**
 * A pill holding one word ("Running", "Critical"), in caption text. The word carries the
 * meaning (WCAG 1.4.1); the colour and the optional icon only repeat it. Its words stay on one
 * line (2026-12-06): a pill never breaks in two; the column around it grows instead. The transparent 1px edge is what forced colours draw in `CanvasText`, so
 * each badge keeps its boundary there.
 */
export const badgeVariants = cva(
    [
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-transparent px-2 py-0.5 text-caption whitespace-nowrap',
        '[&_svg]:size-3.5 [&_svg]:shrink-0',
    ],
    {
        variants: {
            variant: {
                neutral: 'bg-muted-bg text-text-2 [--dot:var(--muted)]',
                info: 'bg-info-bg text-info-text [--dot:var(--link)]',
                ok: 'bg-ok-bg text-ok-text [--dot:var(--ok)]',
                warn: 'bg-warn-bg text-warn-text [--dot:var(--warn)]',
                mod: 'bg-mod-bg text-mod-text [--dot:var(--mod)]',
                err: 'bg-err-bg text-err-text [--dot:var(--err)]',
            },
        },
        defaultVariants: { variant: 'neutral' },
    },
);

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {
    /** Drawn 14px before the word, in its colour; decorative, so kept out of the badge's text. */
    readonly icon?: ReactNode;
    /**
     * A 6px dot in the badge's colour before the word: `true` still, `live` pulsing
     * (running work), `waiting` a breathing dashed ring (queued). Decorative.
     */
    readonly dot?: boolean | 'live' | 'waiting';
}

/** A status word on a pill: a `<span>` with no role, not focusable. */
export function Badge({ className, variant, icon, dot, children, ...props }: BadgeProps) {
    return (
        <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props}>
            {dot === 'waiting' ? (
                <span
                    aria-hidden="true"
                    className="m-breathe size-1.5 shrink-0 rounded-full border-[1.5px] border-dashed border-(--dot)"
                />
            ) : (
                dot && (
                    <span
                        aria-hidden="true"
                        className={cn(
                            'size-1.5 shrink-0 rounded-full bg-(--dot)',
                            dot === 'live' && 'm-pulse',
                        )}
                    />
                )
            )}
            {icon !== undefined && icon !== null && (
                <span aria-hidden="true" className="inline-flex shrink-0">
                    {icon}
                </span>
            )}
            {children}
        </span>
    );
}
