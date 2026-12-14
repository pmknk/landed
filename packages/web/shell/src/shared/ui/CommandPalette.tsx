import { useRouter } from '@tanstack/react-router';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
    focusRingField,
    focusRingInside,
} from '@landed/design-system';
import { CornerDownLeft, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

/** A place the palette can jump to: its label, path, an optional group ("Storefront") and icon. */
export interface CommandTarget {
    readonly label: string;
    readonly to: string;
    readonly group?: string;
    readonly icon?: LucideIcon;
}

export interface CommandPaletteProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly targets: readonly CommandTarget[];
}

/** The text a target is found by: its label and its group, case- and accent-insensitive. */
const searchable = (text: string) =>
    text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLocaleLowerCase();

/**
 * "Search or jump to…": a dialog with a combobox over the workspace's pages.
 * Typing filters the list; ↑ and ↓ move the active option (`aria-activedescendant`),
 * Enter opens it, Escape closes. The number of matches is announced politely.
 */
export function CommandPalette({ open, onOpenChange, targets }: CommandPaletteProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const router = useRouter();
    const listId = useId();
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);

    const matches = useMemo(() => {
        const words = searchable(query).split(/\s+/).filter(Boolean);
        return targets.filter((target) => {
            const text = searchable(`${target.label} ${target.group ?? ''}`);
            return words.every((word) => text.includes(word));
        });
    }, [query, targets]);

    useEffect(() => {
        if (!open) setQuery('');
    }, [open]);
    useEffect(() => setActive(0), [query]);

    const go = (target: CommandTarget | undefined) => {
        if (!target) return;
        onOpenChange(false);
        void router.navigate({ to: target.to });
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (matches.length === 0) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive((current) => (current + step + matches.length) % matches.length);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            go(matches[active]);
        }
    };

    const optionId = (index: number) => `${listId}-${index}`;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                closeLabel={t('commandPalette.close')}
                className="top-[18vh] max-w-[34rem] translate-y-0 gap-0 overflow-hidden p-0"
            >
                <DialogTitle className="sr-only">{t('commandPalette.title')}</DialogTitle>
                <DialogDescription className="sr-only">
                    {t('commandPalette.hint')}
                </DialogDescription>
                {/* The search row's bottom edge marks the focus: the panel's corners are the
                    dialog's, and a ring around the borderless input would be square. */}
                <div
                    {...focusRingField}
                    className="flex items-center gap-2.5 border-b border-line px-4 pe-12 transition-[border-color] duration-150 [--field-outline-offset:-3px] focus-within:border-indicator"
                >
                    <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <input
                        role="combobox"
                        aria-expanded="true"
                        aria-controls={listId}
                        aria-autocomplete="list"
                        aria-activedescendant={matches.length > 0 ? optionId(active) : undefined}
                        aria-label={t('commandPalette.title')}
                        placeholder={t('workspaceNav.search')}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={onKeyDown}
                        {...focusRingInside}
                        className="h-12 min-w-0 flex-1 bg-transparent text-body-lg text-foreground outline-none placeholder:text-muted-foreground"
                    />
                </div>
                <ul
                    id={listId}
                    role="listbox"
                    aria-label={t('commandPalette.results')}
                    className="max-h-[min(22rem,60dvh)] overflow-y-auto p-1.5"
                >
                    {matches.map((target, index) => {
                        const Icon = target.icon;
                        const selected = index === active;
                        return (
                            <li
                                key={target.to}
                                id={optionId(index)}
                                role="option"
                                aria-selected={selected}
                                onMouseMove={() => setActive(index)}
                                onClick={() => go(target)}
                                className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-ctl px-2.5 text-body text-text-2 aria-selected:bg-active-bg aria-selected:text-foreground [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground forced-colors:aria-selected:outline"
                            >
                                {Icon && <Icon aria-hidden="true" />}
                                <span className="min-w-0 flex-1 truncate">{target.label}</span>
                                {target.group && (
                                    <span className="truncate text-small text-muted-foreground">
                                        {target.group}
                                    </span>
                                )}
                                {selected && (
                                    <CornerDownLeft
                                        aria-hidden="true"
                                        className="size-3.5 text-muted-foreground"
                                    />
                                )}
                            </li>
                        );
                    })}
                </ul>
                {matches.length === 0 && (
                    <p className="px-4 pb-5 pt-2 text-body text-muted-foreground">
                        {t('commandPalette.noResults')}
                    </p>
                )}
                <p role="status" className="sr-only">
                    {t('commandPalette.count', { count: matches.length })}
                </p>
            </DialogContent>
        </Dialog>
    );
}
