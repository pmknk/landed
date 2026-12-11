import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { useEffect, type ComponentProps, type MouseEvent } from 'react';
import { cn } from '../../lib/cn';
import { actionFocusRing } from '../../lib/focus-ring';
import { isDevelopment } from '../../lib/is-development';
import { Spinner } from '../Spinner/Spinner';

/**
 * shadcn's button, restyled with the Landed tokens. A long label wraps (no `nowrap`, a minimum
 * height, centred text), and no size goes below 40px. `no-underline` lets an `asChild` link
 * drop the plain link style; the `link` variant puts the underline back.
 */
export const buttonVariants = cva(
    [
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-ctl border text-center text-label no-underline',
        'transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:active:scale-100',
        '[&_.arr]:transition-transform [&:hover_.arr]:translate-x-[3px]',
        actionFocusRing,
        'disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress',
        '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
    ],
    {
        variants: {
            variant: {
                primary:
                    'border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover hover:shadow-[0_0_0_1px_var(--accent-line),0_10px_28px_-10px_var(--primary)]',
                secondary:
                    'border-line-2 bg-raised text-foreground hover:border-line-3 hover:bg-muted-bg',
                outline:
                    'border-line-2 bg-raised text-foreground hover:border-line-3 hover:bg-muted-bg',
                ghost: 'border-transparent bg-transparent text-text-2 hover:bg-muted-bg hover:text-foreground',
                destructive: 'border-err bg-err text-on-err hover:brightness-110',
                link: 'border-transparent bg-transparent text-link underline decoration-1 decoration-current/40 underline-offset-3 hover:decoration-current',
            },
            size: {
                sm: 'min-h-8 px-2.5 py-1',
                md: 'min-h-8 px-3 py-1.5',
                lg: 'min-h-10 px-4 py-2 text-body font-semibold [&_svg]:size-5',
                /** Square, as tall as `md`, holding only an icon; it needs an `aria-label`. */
                icon: 'min-h-8 min-w-8 px-2 py-1.5 [&_svg]:my-0.5',
            },
        },
        compoundVariants: [{ variant: 'link', className: 'min-h-6 px-0 py-0' }],
        defaultVariants: { variant: 'primary', size: 'md' },
    },
);

interface ButtonBaseProps
    extends Omit<ComponentProps<'button'>, 'disabled'>,
        VariantProps<typeof buttonVariants> {}

interface ButtonElementProps extends ButtonBaseProps {
    readonly asChild?: false;
    /**
     * Pending: a spinner before the label, `aria-busy` and `aria-disabled`, but still
     * focusable. Clicks do nothing and the button cannot submit its form.
     */
    readonly loading?: boolean;
    /** Screen-reader text added to the name while loading (ADR 0007); "Loading" by default. */
    readonly loadingLabel?: string;
    readonly disabled?: boolean;
}

/**
 * `asChild` renders the single child (e.g. an `<a>`) with the button styles instead of a
 * `<button>`. Loading and disabled are `<button>` states (a link has no native disabled and
 * no form to submit), so they are refused with it.
 */
interface ButtonAsChildProps extends ButtonBaseProps {
    readonly asChild: true;
    readonly loading?: false;
    readonly loadingLabel?: never;
    readonly disabled?: false;
}

export type ButtonProps = ButtonElementProps | ButtonAsChildProps;

/**
 * Cancelling the click stops both a click and the form's implicit submission (Enter in a
 * field), which the browser runs as a click on the default button.
 */
function preventActivation(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
}

export function Button({
    className,
    variant,
    size,
    asChild = false,
    loading = false,
    loadingLabel = 'Loading',
    type = 'button',
    onClick,
    children,
    ...props
}: ButtonProps) {
    const classes = cn(buttonVariants({ variant, size }), className);
    // Refused with asChild (types say so too); named in a development warning.
    const refused = asChild
        ? [loading && 'loading', props.disabled && 'disabled'].filter(Boolean).join(' or ')
        : '';

    useEffect(() => {
        if (!refused || !isDevelopment()) return;
        console.warn(
            `Button: asChild cannot be ${refused}; those are <button> states. ` +
                'Render a Button without asChild for a pending or disabled action.',
        );
    }, [refused]);

    if (asChild) {
        return (
            <Slot.Root data-slot="button" className={classes} onClick={onClick} {...props}>
                {children}
            </Slot.Root>
        );
    }

    return (
        <button
            data-slot="button"
            type={type}
            className={classes}
            {...props}
            aria-disabled={loading || props['aria-disabled']}
            aria-busy={loading || props['aria-busy']}
            onClick={loading ? preventActivation : onClick}
        >
            {loading && <Spinner />}
            {children}
            {loading && <span className="sr-only">{loadingLabel}</span>}
        </button>
    );
}
