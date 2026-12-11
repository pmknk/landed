import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@landed/design-system';
import { Ellipsis } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';

/** One entry of an item page's "More actions" menu. */
export interface ItemAction {
    readonly key: string;
    readonly label: string;
    /** A decorative icon (`aria-hidden`); hidden while `loading`, where the spinner stands. */
    readonly icon: ReactNode;
    readonly onSelect: () => void;
    readonly disabled?: boolean;
    readonly loading?: boolean;
    readonly loadingLabel?: string;
    /** Drawn in red, after a separator at the end of the menu (e.g. Delete). */
    readonly destructive?: boolean;
}

export interface ItemActionsMenuProps {
    readonly actions: readonly ItemAction[];
}

/**
 * The "More actions" icon button of an item page's header and its menu: the plain actions, then
 * a separator and the destructive ones. Nothing when there is no action. An action runs once
 * the menu has closed and focused its trigger again, so a dialog it opens takes focus from the
 * trigger and gives it back there. The dialogs themselves live outside the menu (its
 * content unmounts when it closes).
 */
export function ItemActionsMenu({ actions }: ItemActionsMenuProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const triggerRef = useRef<HTMLButtonElement>(null);
    // The chosen action, run once the menu has closed and focused its trigger again.
    const chosen = useRef<(() => void) | null>(null);
    if (actions.length === 0) return null;
    const plain = actions.filter((action) => !action.destructive);
    const destructive = actions.filter((action) => action.destructive);

    function item(action: ItemAction) {
        return (
            <DropdownMenuItem
                key={action.key}
                variant={action.destructive ? 'destructive' : 'default'}
                disabled={action.disabled ?? false}
                loading={action.loading ?? false}
                {...(action.loadingLabel ? { loadingLabel: action.loadingLabel } : {})}
                onSelect={() => {
                    chosen.current = action.onSelect;
                }}
            >
                {!action.loading && action.icon}
                {action.label}
            </DropdownMenuItem>
        );
    }

    return (
        <TooltipProvider>
            <DropdownMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={triggerRef}
                                type="button"
                                variant="secondary"
                                size="icon"
                                aria-label={t('moreActions')}
                            >
                                <Ellipsis aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent>{t('moreActions')}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(event) => {
                        const run = chosen.current;
                        if (run === null) return;
                        chosen.current = null;
                        event.preventDefault();
                        triggerRef.current?.focus();
                        run();
                    }}
                >
                    {plain.length > 0 && <DropdownMenuGroup>{plain.map(item)}</DropdownMenuGroup>}
                    {plain.length > 0 && destructive.length > 0 && <DropdownMenuSeparator />}
                    {destructive.length > 0 && (
                        <DropdownMenuGroup>{destructive.map(item)}</DropdownMenuGroup>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </TooltipProvider>
    );
}
