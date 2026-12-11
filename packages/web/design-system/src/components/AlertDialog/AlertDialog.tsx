import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ComponentProps,
    type MouseEvent,
} from 'react';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../theme/useReducedMotion';
import { Button, type ButtonProps } from '../Button/Button';

/** What the parts share: whether the caller controls `open`, and whether the action is pending. */
interface AlertDialogState {
    readonly controlled: boolean;
    readonly pending: boolean;
    readonly setPending: (pending: boolean) => void;
}

const AlertDialogContext = createContext<AlertDialogState>({
    controlled: false,
    pending: false,
    setPending: () => undefined,
});

/**
 * shadcn's alert dialog on Radix (`radix-ui`), restyled with the Landed tokens: modal and
 * portalled, over a scrim that does not close it, with focus trapped inside and given back
 * on close. Focus starts on `AlertDialogCancel`, never on the (destructive) action. While the
 * action is `loading`, Escape and Cancel do not close it.
 */
export function AlertDialog(props: ComponentProps<typeof AlertDialogPrimitive.Root>) {
    const [pending, setPending] = useState(false);
    const controlled = props.open !== undefined;
    const state = useMemo(() => ({ controlled, pending, setPending }), [controlled, pending]);
    return (
        <AlertDialogContext.Provider value={state}>
            <AlertDialogPrimitive.Root {...props} />
        </AlertDialogContext.Provider>
    );
}

export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;

/**
 * The dialog's card on its scrim: a `raised` card with a `line` border, the card radius and
 * `shadow-popover`, at most 28rem wide with a 16px gutter, scrolling inside when taller than
 * the viewport. Focus goes back to the element focused before it opened (the trigger, or
 * for a controlled `open` whatever opened it).
 */
export function AlertDialogContent({
    className,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onEscapeKeyDown,
    ...props
}: ComponentProps<typeof AlertDialogPrimitive.Content>) {
    const { pending } = useContext(AlertDialogContext);
    const reducedMotion = useReducedMotion();
    const opener = useRef<HTMLElement | null>(null);
    return (
        <AlertDialogPrimitive.Portal>
            <AlertDialogPrimitive.Overlay
                data-slot="alert-dialog-overlay"
                className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] data-[state=open]:animate-[landed-fade_200ms_ease-out]"
            />
            <AlertDialogPrimitive.Content
                data-slot="alert-dialog-content"
                aria-modal="true"
                className={cn(
                    'fixed left-1/2 top-1/2 z-50 grid w-[calc(100vw-2rem)] max-w-[28rem] max-h-[min(85dvh,calc(100dvh-2rem))] -translate-x-1/2 -translate-y-1/2 content-start gap-4 overflow-y-auto [scrollbar-width:thin] rounded-panel border border-line-2 bg-raised p-6 text-body text-foreground shadow-dialog',
                    'focus-visible:shadow-popover forced-colors:border-[color:CanvasText]',
                    !reducedMotion &&
                        'data-[state=open]:animate-[landed-dialog-in_260ms_var(--spring)]',
                    className,
                )}
                {...props}
                onOpenAutoFocus={(event) => {
                    // Still the element that opened it: focus moves to Cancel after this.
                    opener.current =
                        document.activeElement instanceof HTMLElement
                            ? document.activeElement
                            : null;
                    onOpenAutoFocus?.(event);
                }}
                onCloseAutoFocus={(event) => {
                    onCloseAutoFocus?.(event);
                    if (event.defaultPrevented) return;
                    const element = opener.current;
                    // Radix gives focus to the trigger, or with no trigger to <body>.
                    if (element?.isConnected && element !== document.body) {
                        event.preventDefault();
                        element.focus();
                    }
                }}
                onEscapeKeyDown={(event) => {
                    if (pending) event.preventDefault();
                    onEscapeKeyDown?.(event);
                }}
            />
        </AlertDialogPrimitive.Portal>
    );
}

/** The title and description, stacked. */
export function AlertDialogHeader({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div data-slot="alert-dialog-header" className={cn('grid gap-2', className)} {...props} />
    );
}

/** The buttons: stacked full-width below the sm breakpoint, in a row at the end from it. */
export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="alert-dialog-footer"
            className={cn('flex flex-col gap-2 sm:flex-row sm:justify-end', className)}
            {...props}
        />
    );
}

/** The dialog's name, a level-2 heading in h3 text. */
export function AlertDialogTitle({
    className,
    ...props
}: ComponentProps<typeof AlertDialogPrimitive.Title>) {
    return (
        <AlertDialogPrimitive.Title
            data-slot="alert-dialog-title"
            className={cn('text-h3 text-foreground', className)}
            {...props}
        />
    );
}

/** The dialog's description, in body text. */
export function AlertDialogDescription({
    className,
    ...props
}: ComponentProps<typeof AlertDialogPrimitive.Description>) {
    return (
        <AlertDialogPrimitive.Description
            data-slot="alert-dialog-description"
            className={cn('text-body text-foreground', className)}
            {...props}
        />
    );
}

export type AlertDialogCancelProps = Omit<ButtonProps, 'asChild' | 'variant'>;

/** An outline Button that closes the dialog, "Cancel" unless children say otherwise. */
export function AlertDialogCancel({
    children = 'Cancel',
    onClick,
    ...props
}: AlertDialogCancelProps) {
    const { pending } = useContext(AlertDialogContext);
    return (
        <AlertDialogPrimitive.Cancel
            asChild
            onClick={(event: MouseEvent<HTMLButtonElement>) => {
                onClick?.(event);
                // A pending action keeps the dialog open.
                if (pending) event.preventDefault();
            }}
        >
            <Button variant="outline" {...props}>
                {children}
            </Button>
        </AlertDialogPrimitive.Cancel>
    );
}

export type AlertDialogActionProps = Omit<ButtonProps, 'asChild'>;

/**
 * The dialog's action, a Button (`variant="destructive"` for a delete) with Button's
 * `loading`. It closes an uncontrolled dialog when chosen; with a controlled `open` it leaves
 * closing to the caller, so an error can show inside the dialog. While `loading` the dialog
 * stays open and a press does nothing.
 */
export function AlertDialogAction({ loading = false, ...props }: AlertDialogActionProps) {
    const { controlled, setPending } = useContext(AlertDialogContext);

    useEffect(() => {
        setPending(loading);
        return () => setPending(false);
    }, [loading, setPending]);

    const button = <Button loading={loading} {...props} />;
    if (controlled) return button;
    return <AlertDialogPrimitive.Action asChild>{button}</AlertDialogPrimitive.Action>;
}
