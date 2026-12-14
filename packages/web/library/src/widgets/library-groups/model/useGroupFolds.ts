import { useCallback, useState } from 'react';
import type { LibraryPage } from './library-group';

/** What a page remembers of its groups: the folded ones, and the big ones shown in full. */
interface Folds {
    readonly folded: readonly string[];
    readonly expanded: readonly string[];
}

const NONE: Folds = { folded: [], expanded: [] };

/** Where a page's folds are kept on this computer. */
const storageKey = (page: LibraryPage): string => `landed.library.groups.${page}`;

const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : [];

function readFolds(page: LibraryPage): Folds {
    try {
        const raw = window.localStorage.getItem(storageKey(page));
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (parsed === null || typeof parsed !== 'object') return NONE;
        const { folded, expanded } = parsed as Record<string, unknown>;
        return { folded: strings(folded), expanded: strings(expanded) };
    } catch {
        return NONE;
    }
}

function writeFolds(page: LibraryPage, folds: Folds): void {
    try {
        window.localStorage.setItem(storageKey(page), JSON.stringify(folds));
    } catch {
        // Storage may be off; the folds then last for this visit only.
    }
}

const toggled = (list: readonly string[], key: string, on: boolean): string[] =>
    on ? [...new Set([...list, key])] : list.filter((one) => one !== key);

/**
 * A page's group folds, remembered on this computer (`localStorage`): which groups are folded,
 * and which big groups show every item rather than the first few.
 */
export function useGroupFolds(page: LibraryPage) {
    const [folds, setFolds] = useState<Folds>(() => readFolds(page));
    const update = useCallback(
        (next: (current: Folds) => Folds) =>
            setFolds((current) => {
                const value = next(current);
                writeFolds(page, value);
                return value;
            }),
        [page],
    );
    return {
        isFolded: (key: string): boolean => folds.folded.includes(key),
        setFolded: (key: string, folded: boolean) =>
            update((current) => ({ ...current, folded: toggled(current.folded, key, folded) })),
        isExpanded: (key: string): boolean => folds.expanded.includes(key),
        setExpanded: (key: string, expanded: boolean) =>
            update((current) => ({
                ...current,
                expanded: toggled(current.expanded, key, expanded),
            })),
    };
}

export type GroupFolds = ReturnType<typeof useGroupFolds>;
