import type { VariantProps } from 'class-variance-authority';
import { Check, ChevronDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { inputVariants } from '../Input/Input';

/**
 * shadcn's select on Radix, restyled with the Landed tokens. The trigger is drawn like Input (its
 * edge, focus ring, error and disabled states, sizes) with a chevron at its end; the list is a
 * `raised` card like DropdownMenu's, and the chosen item shows a check mark. Radix moves focus
 * between the items (arrow keys, Home, End, typeahead) and closes on Escape.
 *
 * An item's value cannot be the empty string: use a sentinel such as `"none"` for "no choice",
 * or `value=""` on the root to show the trigger's placeholder.
 */
export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export interface SelectTriggerProps
    extends ComponentProps<typeof SelectPrimitive.Trigger>,
        VariantProps<typeof inputVariants> {}

/** The control: names itself from a `<label htmlFor>` or `aria-label`, as a native select. */
export function SelectTrigger({ className, inputSize, children, ...props }: SelectTriggerProps) {
    return (
        <SelectPrimitive.Trigger
            data-slot="select-trigger"
            className={cn(
                inputVariants({ inputSize }),
                'flex max-w-full cursor-default items-center justify-between gap-2 pe-2 text-start whitespace-nowrap',
                'data-placeholder:text-muted-foreground [&>span]:min-w-0 [&>span]:truncate',
                className,
            )}
            {...props}
        >
            {children}
            <SelectPrimitive.Icon asChild>
                <ChevronDown
                    aria-hidden="true"
                    className="size-4 flex-none text-muted-foreground forced-colors:text-[color:CanvasText]"
                />
            </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
    );
}

/** The list's card, under the trigger and at least as wide. */
export function SelectContent({
    className,
    children,
    position = 'popper',
    ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
    return (
        <SelectPrimitive.Portal>
            <SelectPrimitive.Content
                data-slot="select-content"
                position={position}
                className={cn(
                    'relative z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-[10px] border border-line-2 bg-raised text-body text-foreground shadow-popover',
                    'data-[state=open]:animate-[landed-scale_180ms_var(--ease-out)] motion-reduce:animate-none',
                    position === 'popper' &&
                        'max-w-[min(32rem,var(--radix-select-content-available-width))] data-[side=bottom]:translate-y-1 data-[side=top]:-translate-y-1',
                    className,
                )}
                {...props}
            >
                <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
            </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
    );
}

/** One choice: 32px, 14px text; the chosen one has a check mark at its end. */
export function SelectItem({
    className,
    children,
    ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
    return (
        <SelectPrimitive.Item
            data-slot="select-item"
            className={cn(
                'relative flex min-h-8 w-full cursor-default items-center gap-2 rounded-ctl py-1.5 ps-2 pe-8 text-start text-body text-foreground outline-none select-none',
                'data-highlighted:bg-muted-bg',
                'forced-colors:data-highlighted:bg-[color:Highlight] forced-colors:data-highlighted:text-[color:HighlightText]',
                'data-disabled:pointer-events-none data-disabled:opacity-50',
                className,
            )}
            {...props}
        >
            <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
            <span className="absolute end-2 inline-flex size-4 items-center justify-center">
                <SelectPrimitive.ItemIndicator>
                    <Check aria-hidden="true" className="size-4" />
                </SelectPrimitive.ItemIndicator>
            </span>
        </SelectPrimitive.Item>
    );
}

export function SelectSeparator({
    className,
    ...props
}: ComponentProps<typeof SelectPrimitive.Separator>) {
    return (
        <SelectPrimitive.Separator
            data-slot="select-separator"
            className={cn('-mx-1 my-1 h-px bg-line', className)}
            {...props}
        />
    );
}

/** A group's heading in the list: small, muted, not a choice. */
export function SelectLabel({ className, ...props }: ComponentProps<typeof SelectPrimitive.Label>) {
    return (
        <SelectPrimitive.Label
            data-slot="select-label"
            className={cn(
                'px-2 pt-1.5 pb-1 text-caption font-semibold tracking-[0.04em] text-muted-foreground uppercase',
                className,
            )}
            {...props}
        />
    );
}
