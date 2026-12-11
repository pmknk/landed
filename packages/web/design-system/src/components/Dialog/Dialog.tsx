import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../theme/useReducedMotion';

// Implemented, not covered by tests (run-templates, TRD R6): the editor of a run template and
// the one-off run choice are the first dialogs that hold a form.

/**
 * A modal dialog on Radix (`radix-ui`) with the Landed tokens: portalled over a scrim, focus
 * trapped inside and given back on close, Escape and the close button close it. Unlike
 * `AlertDialog` it holds a form and is wider (at most 36rem).
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
    /** The close button's accessible name. */
    readonly closeLabel: string;
}

/**
 * The dialog's card: a raised card as tall as its content, at most 85% of the viewport. It is
 * a flex column (a `<form>` directly inside is one too), so the header and the footer keep
 * their place and only a `DialogBody` scrolls when the content is taller. A dialog without a
 * body scrolls as a whole, as a fallback.
 */
export function DialogContent({ className, children, closeLabel, ...props }: DialogContentProps) {
    const reducedMotion = useReducedMotion();
    return (
        <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay
                data-slot="dialog-overlay"
                className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] data-[state=open]:animate-[landed-fade_200ms_ease-out]"
            />
            <DialogPrimitive.Content
                data-slot="dialog-content"
                className={cn(
                    'fixed left-1/2 top-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-[36rem] max-h-[min(85dvh,calc(100dvh-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-panel border border-line-2 bg-raised p-6 text-body text-foreground shadow-dialog',
                    // A form that holds the header, body and footer is the column itself.
                    '[&>form]:flex [&>form]:min-h-0 [&>form]:flex-col [&>*]:min-w-0',
                    'forced-colors:border-[color:CanvasText]',
                    !reducedMotion &&
                        'data-[state=open]:animate-[landed-dialog-in_260ms_var(--spring)]',
                    className,
                )}
                {...props}
            >
                {children}
                <DialogPrimitive.Close
                    aria-label={closeLabel}
                    className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-ctl text-muted-foreground hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                >
                    <X aria-hidden="true" className="size-4" />
                </DialogPrimitive.Close>
            </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
    );
}

/** The title and description, stacked; room on the right for the close button. */
export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-header"
            className={cn('grid shrink-0 gap-1.5 pr-8', className)}
            {...props}
        />
    );
}

/**
 * The part of a dialog between its header and its footer, and the only part that scrolls
 * (a thin scrollbar with its gutter kept, so nothing moves when it appears). Nothing inside
 * it should scroll on its own.
 */
export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-body"
            className={cn(
                // `relative`: absolutely placed descendants (sr-only labels) are clipped here, so they never
                // make the dialog itself taller than its content and scroll it a second time.
                'relative min-h-0 shrink overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] [scrollbar-width:thin]',
                className,
            )}
            {...props}
        />
    );
}

/** The buttons: stacked below sm, in a row at the end from it. */
export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn(
                'flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end',
                className,
            )}
            {...props}
        />
    );
}

/** The dialog's name, a level-2 heading in h3 text. */
export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
    return (
        <DialogPrimitive.Title
            data-slot="dialog-title"
            className={cn('text-h3 text-foreground', className)}
            {...props}
        />
    );
}

/** The dialog's description, in muted small text. */
export function DialogDescription({
    className,
    ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn('text-small text-muted-foreground', className)}
            {...props}
        />
    );
}
