import { Popover as PopoverPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/**
 * shadcn's popover on Radix, restyled with the Landed tokens: a `raised` card with a `line-2`
 * border, a 12px radius and `shadow-popover`, like DropdownMenu's card. Radix moves focus into
 * it when it opens, closes it on Escape or a click outside and gives focus back to the trigger.
 * Its content is a dialog: name it with `aria-label` (or `aria-labelledby`).
 */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;
export const PopoverClose = PopoverPrimitive.Close;

/** The popover's card; `sideOffset` 6px and `align="end"` by default. */
export function PopoverContent({
    className,
    sideOffset = 6,
    align = 'end',
    ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
    return (
        <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
                data-slot="popover-content"
                sideOffset={sideOffset}
                align={align}
                className={cn(
                    'z-50 w-95 max-w-(--radix-popover-content-available-width) origin-(--radix-popover-content-transform-origin) rounded-[12px] border border-line-2 bg-raised p-3.5 text-body text-foreground shadow-popover outline-none',
                    'data-[state=open]:animate-[landed-scale_180ms_var(--ease-out)] motion-reduce:animate-none',
                    className,
                )}
                {...props}
            />
        </PopoverPrimitive.Portal>
    );
}
