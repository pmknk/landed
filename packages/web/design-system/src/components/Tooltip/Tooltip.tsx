import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/** Lets tooltips under it open at once after one was shown; one per page or widget is enough. */
export function TooltipProvider({
    delayDuration = 300,
    ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
    return <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />;
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

/**
 * Radix's tooltip, with the Landed tokens: a small dark label beside its trigger, on hover and
 * on keyboard focus. Its text is the trigger's description; it never holds anything to act on.
 */
export function TooltipContent({
    className,
    sideOffset = 6,
    children,
    ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
    return (
        <TooltipPrimitive.Portal>
            <TooltipPrimitive.Content
                sideOffset={sideOffset}
                className={cn(
                    'z-50 rounded-[6px] bg-foreground px-2 py-1 text-small text-background shadow-popover',
                    className,
                )}
                {...props}
            >
                {children}
            </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
    );
}
