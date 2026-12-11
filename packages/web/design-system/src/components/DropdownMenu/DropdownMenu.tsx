import { Check } from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Spinner } from '../Spinner/Spinner';

/**
 * shadcn's dropdown menu on Radix, restyled with the Landed tokens: a `raised` card with a `line`
 * border, the card radius and `shadow-popover`; 32px items with 14px text. Radix moves focus
 * between the items (arrow keys, Home, End, typeahead), closes on Escape and gives focus back
 * to the trigger. The focused item is shown by its `muted-bg` highlight, not by the focus
 * ring; in forced colours it is `Highlight` with the 3px outline of the base layer.
 */
export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuGroup = DropdownMenuPrimitive.Group;
export const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

export interface DropdownMenuContentProps
    extends ComponentProps<typeof DropdownMenuPrimitive.Content> {
    /**
     * Drawn where it is declared instead of at the end of `<body>`, so it stays inside its
     * landmark and the reading order (it is positioned `fixed` either way). Off by default.
     */
    readonly inline?: boolean;
}

/**
 * The menu's card; `sideOffset` 4px by default. Radix names the menu by its trigger; an
 * `aria-label` names it instead.
 */
export function DropdownMenuContent({
    className,
    sideOffset = 4,
    inline = false,
    ...props
}: DropdownMenuContentProps) {
    const ownName = props['aria-label'] !== undefined && props['aria-labelledby'] === undefined;
    const content = (
        <DropdownMenuPrimitive.Content
            data-slot="dropdown-menu-content"
            sideOffset={sideOffset}
            {...(ownName ? { 'aria-labelledby': undefined } : {})}
            className={cn(
                'z-50 grid min-w-48 max-w-(--radix-dropdown-menu-content-available-width) origin-(--radix-dropdown-menu-content-transform-origin) rounded-[10px] border border-line-2 bg-raised p-1 text-body text-foreground shadow-popover',
                'data-[state=open]:animate-[landed-scale_180ms_var(--ease-out)] motion-reduce:animate-none',
                // Focused from script when it opens by pointer: it keeps its own shadow.
                'focus-visible:shadow-popover',
                className,
            )}
            {...props}
        />
    );
    return inline ? (
        content
    ) : (
        <DropdownMenuPrimitive.Portal>{content}</DropdownMenuPrimitive.Portal>
    );
}

/** What every item shares: 32px, 14px text, the highlight in place of a focus ring. */
const ITEM = [
    'relative flex min-h-8 cursor-default select-none items-center gap-2 rounded-ctl px-2 py-1.5 text-start text-body text-foreground no-underline',
    'focus-visible:shadow-none data-highlighted:bg-muted-bg',
    'forced-colors:data-highlighted:bg-[color:Highlight] forced-colors:data-highlighted:text-[color:HighlightText]',
    'data-disabled:pointer-events-none data-disabled:opacity-50 aria-busy:cursor-progress',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
];

export interface DropdownMenuItemProps extends ComponentProps<typeof DropdownMenuPrimitive.Item> {
    /**
     * Pending, as Button's `loading`: a spinner before the label, `aria-busy` and
     * `aria-disabled`, still focusable; choosing it again does nothing and keeps the menu open.
     */
    readonly loading?: boolean;
    /** Screen-reader text added to the name while loading (ADR 0007); "Loading" by default. */
    readonly loadingLabel?: string;
    /** `destructive` draws the item in `err-text` with an `err-bg` highlight, e.g. Delete. */
    readonly variant?: 'default' | 'destructive';
}

/** One action or link of the menu (`asChild` for a link). */
export function DropdownMenuItem({
    className,
    loading = false,
    loadingLabel = 'Loading',
    variant = 'default',
    onSelect,
    children,
    ...props
}: DropdownMenuItemProps) {
    return (
        <DropdownMenuPrimitive.Item
            data-slot="dropdown-menu-item"
            data-variant={variant}
            className={cn(
                ITEM,
                variant === 'destructive' && 'text-err-text data-highlighted:bg-err-bg',
                className,
            )}
            {...props}
            aria-busy={loading || props['aria-busy']}
            aria-disabled={loading || props['aria-disabled']}
            onSelect={(event) => {
                if (!loading) {
                    onSelect?.(event);
                    return;
                }
                event.preventDefault();
            }}
        >
            {props.asChild ? (
                children
            ) : (
                <>
                    {loading && <Spinner />}
                    {children}
                    {loading && <span className="sr-only">{loadingLabel}</span>}
                </>
            )}
        </DropdownMenuPrimitive.Item>
    );
}

/**
 * One choice of a `DropdownMenuRadioGroup`: the checked one shows a check mark at its start, so
 * it stands out without colour (and in forced colours).
 */
export function DropdownMenuRadioItem({
    className,
    children,
    ...props
}: ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
    return (
        <DropdownMenuPrimitive.RadioItem
            data-slot="dropdown-menu-radio-item"
            className={cn(ITEM, 'ps-8', className)}
            {...props}
        >
            <span className="absolute start-2 inline-flex size-4 items-center justify-center">
                <DropdownMenuPrimitive.ItemIndicator>
                    <Check aria-hidden="true" />
                </DropdownMenuPrimitive.ItemIndicator>
            </span>
            {children}
        </DropdownMenuPrimitive.RadioItem>
    );
}

/** A heading-like line of text in the menu (not an item: it takes no focus). */
export function DropdownMenuLabel({
    className,
    ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Label>) {
    return (
        <DropdownMenuPrimitive.Label
            data-slot="dropdown-menu-label"
            className={cn('px-2 py-1.5 text-small text-muted-foreground', className)}
            {...props}
        />
    );
}

/** A 1px `line` rule between groups of items. */
export function DropdownMenuSeparator({
    className,
    ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
    return (
        <DropdownMenuPrimitive.Separator
            data-slot="dropdown-menu-separator"
            className={cn('-mx-1 my-1 h-px bg-line', className)}
            {...props}
        />
    );
}
