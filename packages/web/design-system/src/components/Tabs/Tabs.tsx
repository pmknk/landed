import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

// Implemented, not covered by tests (project settings tabs, 2026-12-06).

/**
 * Tabs on Radix: a row of tabs with the panel of the chosen one below. The arrow keys move
 * between tabs and choose (`activationMode` "automatic"); Tab leaves the row for the panel.
 */
export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
    return <TabsPrimitive.Root className={cn('grid min-w-0 gap-6', className)} {...props} />;
}

/**
 * The row of tabs: underlined (an inset shadow, so the chosen tab's line overlaps it without
 * overflowing), scrolling sideways without a scrollbar when it does not fit.
 */
export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
    return (
        <TabsPrimitive.List
            className={cn(
                'flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                className,
            )}
            {...props}
        />
    );
}

/**
 * One tab: muted until chosen, then the text colour with a 2px underline (forced colours draw
 * it as `Highlight`); keyboard focus rings it from inside.
 */
export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
    return (
        <TabsPrimitive.Trigger
            className={cn(
                'inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-2.5 pt-1 pb-2 text-label text-muted-foreground transition-colors duration-200',
                'hover:text-foreground data-[state=active]:text-foreground',
                // The underline grows from the centre: a third on hover, whole when chosen.
                'before:pointer-events-none before:absolute before:inset-x-2.5 before:-bottom-0.5 before:h-0.5 before:origin-center before:scale-x-0 before:rounded-full before:bg-accent-line before:transition-transform before:duration-300 before:ease-[var(--ease-out)]',
                'hover:before:scale-x-[0.35] data-[state=active]:before:scale-x-100',
                'forced-colors:data-[state=active]:border-[Highlight]',
                // Keyboard focus: a rounded 2px ring inside the tab, clear of its underline, so the row's
                // sideways scroll never clips it (2026-12-06; implemented, not covered by tests).
                'relative focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-transparent',
                'focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-x-0 focus-visible:after:top-0 focus-visible:after:bottom-1 focus-visible:after:rounded-ctl focus-visible:after:shadow-[inset_0_0_0_2px_var(--primary)]',
                'disabled:pointer-events-none disabled:opacity-50',
                className,
            )}
            {...props}
        />
    );
}

/** The panel of one tab; focusable so Tab from the row reaches it. */
export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
    return (
        <TabsPrimitive.Content
            className={cn(
                'grid min-w-0 gap-6 rounded-box focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent',
                className,
            )}
            {...props}
        />
    );
}
