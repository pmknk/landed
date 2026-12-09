import { cva, type VariantProps } from 'class-variance-authority';
import { useEffect, useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { isDevelopment } from '../../lib/is-development';

/**
 * The `<progress>` is the track: `appearance: none` replaces the native drawing (it is what
 * Firefox draws; WebKit draws its `::-webkit-progress-bar` inside it, left transparent). The
 * fill is `::-webkit-progress-value` (WebKit) and `::-moz-progress-bar` (Firefox), in the
 * tone's colour. An indeterminate bar is an empty, static track (TRD Q15). The fill changes
 * width with a transition only under `prefers-reduced-motion: no-preference`. In forced
 * colours the bar is drawn in system colours: a `CanvasText` edge and a `Highlight` fill.
 */
const progressVariants = cva(
    [
        'block h-1.5 w-full appearance-none overflow-hidden rounded-full border border-control bg-muted-bg',
        '[&::-webkit-progress-bar]:bg-transparent',
        'motion-safe:[&::-webkit-progress-value]:transition-[width] motion-safe:[&::-webkit-progress-value]:duration-300',
        'motion-safe:[&::-moz-progress-bar]:transition-[width] motion-safe:[&::-moz-progress-bar]:duration-300',
        '[&:indeterminate::-moz-progress-bar]:bg-transparent',
        'forced-colors:border-[color:CanvasText] forced-colors:bg-[color:Canvas] forced-colors:forced-color-adjust-none',
        'forced-colors:[&::-webkit-progress-value]:bg-[color:Highlight] forced-colors:[&::-moz-progress-bar]:bg-[color:Highlight]',
    ],
    {
        variants: {
            tone: {
                default:
                    '[&::-webkit-progress-value]:bg-indicator [&::-moz-progress-bar]:bg-indicator',
                ok: '[&::-webkit-progress-value]:bg-ok [&::-moz-progress-bar]:bg-ok',
                warn: '[&::-webkit-progress-value]:bg-warn [&::-moz-progress-bar]:bg-warn',
                err: '[&::-webkit-progress-value]:bg-err [&::-moz-progress-bar]:bg-err',
            },
        },
        defaultVariants: { tone: 'default' },
    },
);

export interface ProgressProps
    extends ComponentProps<'progress'>,
        VariantProps<typeof progressVariants> {
    /** Visible text above the bar that names it ("Scan: Running"). */
    readonly label?: ReactNode;
    /** The amount in words ("1 of 2 pages"), shown after the label and read as `aria-valuetext`. */
    readonly valueText?: string;
}

/**
 * A native `<progress>` (role `progressbar`), named by `label` or by the caller's
 * `aria-label` / `aria-labelledby`. Without `value` it is indeterminate. It is not a live
 * region: the page's own status region announces progress.
 */
export function Progress({ className, tone, label, valueText, max = 1, ...props }: ProgressProps) {
    const labelId = `${useId()}-label`;
    const hasLabel = label !== undefined && label !== null;
    const labelledBy =
        [hasLabel ? labelId : undefined, props['aria-labelledby']].filter(Boolean).join(' ') ||
        undefined;
    const unnamed = !labelledBy && !props['aria-label'];

    useEffect(() => {
        if (!unnamed || !isDevelopment()) return;
        console.warn(
            'Progress: the bar has no name. Give it a label, an aria-label or an aria-labelledby.',
        );
    }, [unnamed]);

    return (
        <div data-slot="progress" className="grid gap-1">
            {(hasLabel || valueText) && (
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 wrap-anywhere">
                    {hasLabel && (
                        <span id={labelId} className="text-label text-foreground">
                            {label}
                        </span>
                    )}
                    {valueText && (
                        <span className="text-small text-muted-foreground">{valueText}</span>
                    )}
                </div>
            )}
            <progress
                className={cn(progressVariants({ tone }), className)}
                max={max}
                aria-valuetext={valueText}
                {...props}
                aria-labelledby={labelledBy}
            />
        </div>
    );
}
