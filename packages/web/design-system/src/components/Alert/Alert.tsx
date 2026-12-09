import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn';

/**
 * shadcn's alert, restyled with the Landed tokens. `err` has a visible `err` edge on `err-bg`
 * (the login design's banner). A banner that `sign-in-form` focuses (`tabIndex={-1}`, so a
 * screen reader announces it) draws no focus ring: it is not a control, and its colour and
 * icon already mark it. `outline-none` drops the browser's own ring; the base layer leaves
 * `[data-slot="alert"]` out of its focus ring, forced colours included.
 */
const alertVariants = cva(
    [
        'grid grid-cols-[1.25rem_1fr] items-start gap-x-3 rounded-box border px-4 py-3 text-foreground',
        'outline-none',
        '[&>svg]:size-5 [&>svg]:translate-y-0.5',
    ],
    {
        variants: {
            variant: {
                info: 'border-line bg-surface [&>svg]:text-link',
                ok: 'border-transparent bg-ok-bg [&>svg]:text-ok',
                warn: 'border-transparent bg-warn-bg [&>svg]:text-warn',
                err: 'border-err bg-err-bg [&>svg]:text-err',
            },
        },
        defaultVariants: { variant: 'info' },
    },
);

type AlertVariant = NonNullable<VariantProps<typeof alertVariants>['variant']>;

const ICONS: Record<AlertVariant, LucideIcon> = {
    info: Info,
    ok: CircleCheck,
    warn: TriangleAlert,
    err: CircleAlert,
};

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {
    /** Replaces the variant's icon; `null` shows none. Pass a decorative (`aria-hidden`) icon. */
    readonly icon?: ReactNode;
}

/**
 * A banner. It has no live-region role by default: a caller that focuses it passes
 * `tabIndex={-1}`, one that does not may pass a `role`.
 */
export function Alert({ className, variant, icon, children, ...props }: AlertProps) {
    const VariantIcon = ICONS[variant ?? 'info'];

    return (
        <div data-slot="alert" className={cn(alertVariants({ variant }), className)} {...props}>
            {icon === undefined ? <VariantIcon aria-hidden="true" /> : icon}
            <div className={cn('grid gap-0.5', icon === null ? 'col-span-2' : 'col-start-2')}>
                {children}
            </div>
        </div>
    );
}

/** The banner's title: a paragraph, never a heading, so the page outline stays one h1. */
export function AlertTitle({ className, ...props }: ComponentProps<'p'>) {
    return <p data-slot="alert-title" className={cn('text-h4', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="alert-description"
            className={cn('text-small text-foreground', className)}
            {...props}
        />
    );
}
