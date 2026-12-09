import { cva } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Info, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../theme/useReducedMotion';

/** How a snackbar reads: a done action, a failed one, or plain news. */
export type SnackbarVariant = 'ok' | 'err' | 'info';

/** How long a snackbar stays, unless hovered or focused. */
export const SNACKBAR_DURATION_MS = 6000;

const snackbarVariants = cva(
    [
        'pointer-events-auto relative grid w-full grid-cols-[1.25rem_1fr_2rem] items-center gap-x-3 overflow-hidden rounded-box border bg-raised py-2 pl-4 pr-2 text-body text-foreground shadow-lift',
        'forced-colors:border-[color:CanvasText]',
        '[&>svg]:size-5',
    ],
    {
        variants: {
            variant: {
                ok: 'border-line-2 [&>svg]:text-ok',
                err: 'border-err [&>svg]:text-err',
                info: 'border-line-2 [&>svg]:text-link',
            },
        },
        defaultVariants: { variant: 'ok' },
    },
);

const ICONS: Record<SnackbarVariant, LucideIcon> = {
    ok: CircleCheck,
    err: CircleAlert,
    info: Info,
};

export interface SnackbarProps extends Omit<ComponentProps<'div'>, 'children'> {
    readonly message: string;
    readonly variant?: SnackbarVariant;
    /** The dismiss button's accessible name. */
    readonly dismissLabel: string;
    /** Called when the snackbar is dismissed or its time is up. */
    readonly onDismiss: () => void;
    /** How long it stays; `null` keeps it until dismissed. */
    readonly durationMs?: number | null;
}

/**
 * A short visible confirmation at the bottom of the screen ("Project Shop created"). It has no
 * live-region role: the caller says the same text in its own polite region, so a screen reader
 * hears it once. It goes away after `durationMs`, never while the pointer is on it or focus is
 * inside it (WCAG 2.2.1), and at once with its dismiss button.
 */
export function Snackbar({
    message,
    variant = 'ok',
    dismissLabel,
    onDismiss,
    durationMs = SNACKBAR_DURATION_MS,
    className,
    ...props
}: SnackbarProps) {
    const reducedMotion = useReducedMotion();
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const dismiss = useRef(onDismiss);
    useEffect(() => {
        dismiss.current = onDismiss;
    });
    const held = hovered || focused;
    const Icon = ICONS[variant];

    useEffect(() => {
        if (durationMs === null || held) return;
        const timer = setTimeout(() => dismiss.current(), durationMs);
        return () => clearTimeout(timer);
    }, [durationMs, held, message]);

    return (
        <div
            data-slot="snackbar"
            data-variant={variant}
            className={cn(
                snackbarVariants({ variant }),
                !reducedMotion && 'animate-[landed-toast_480ms_var(--spring)]',
                className,
            )}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}
            {...props}
        >
            <Icon aria-hidden="true" />
            <p>{message}</p>
            <button
                type="button"
                aria-label={dismissLabel}
                onClick={onDismiss}
                className="inline-flex size-8 items-center justify-center rounded-ctl text-muted-foreground hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <X aria-hidden="true" className="size-4" />
            </button>
            {durationMs !== null && (
                <span
                    key={message}
                    aria-hidden="true"
                    data-slot="snackbar-timer"
                    className="m-drain absolute inset-x-0 bottom-0 h-0.5 bg-primary motion-reduce:hidden"
                    style={{
                        animationDuration: `${durationMs}ms`,
                        animationPlayState: held ? 'paused' : 'running',
                    }}
                />
            )}
        </div>
    );
}
