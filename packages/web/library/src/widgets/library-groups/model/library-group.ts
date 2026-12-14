import type { ReactElement, ReactNode } from 'react';

/** Which library page a grouped list is on; its folds are kept per page. */
export type LibraryPage = 'instructions' | 'skills' | 'agents';

/** Where an item comes from: the workspace itself, a repository, or a worker's machine. */
export type LibrarySource =
    | { readonly location: 'landed' }
    | { readonly location: 'repo'; readonly name: string }
    | { readonly location: 'global'; readonly name: string };

/** What a row's link is given: a class in place of the name link's, and a label. */
export interface LinkAttrs {
    readonly className?: string;
    readonly 'aria-label'?: string;
}

/** The class of an item's name as its link. */
export const NAME_LINK = 'text-foreground no-underline hover:underline';

/** One item of a grouped list, as a row. */
export interface LibraryRow {
    /** Unique on the page, stable across reloads. */
    readonly key: string;
    readonly name: string;
    /** Files (`CLAUDE.md`, `review.md`, a skill's folder) are named in mono. */
    readonly mono?: boolean;
    /** One line: what it is for. */
    readonly description: string;
    /** More text a search looks in besides the name and the description. */
    readonly searchText?: string;
    /** The decorative tile before the name. */
    readonly icon: ReactNode;
    /**
     * The link that opens the item, around `children`: the name (styled as a name link), and
     * the row's Open button (with the button's class and a label naming the item).
     */
    readonly link: (children: ReactNode, attrs?: LinkAttrs) => ReactElement;
    /** A kind chip after the name (`Rule`, `Instruction`); left out where the icon says it. */
    readonly typeChip?: string;
    /** "project memory", pinned first in its group (a `CLAUDE.md`). */
    readonly pinned?: boolean;
    /** A muted note after the name: its folder (`.claude/rules/`), its role. */
    readonly hint?: string;
    readonly source: LibrarySource;
    /** Chips before the source chip (an agent's MCP servers, commands, skills). */
    readonly chips?: ReactNode;
    /** Muted text at the end ("Used by 2 agents", "copied to Landed"); hidden while acting. */
    readonly meta?: ReactNode;
    /** Buttons after Open, shown on hover and focus with it (Copy into Landed, Test run). */
    readonly actions?: ReactNode;
}

/** A repository's or a machine's items. */
export interface LibraryGroup {
    /** Unique on the page and stable: its fold is remembered by it. */
    readonly key: string;
    readonly location: 'repo' | 'global';
    /** The repository's key or the worker's name. */
    readonly name: string;
    /** After the name: the branch it is read from, or `~/.claude`. */
    readonly detail: string;
    readonly rows: readonly LibraryRow[];
    /** The muted line of a group without items ("No .claude/agents on develop"). */
    readonly empty: string;
    /** When its items were last read; null when unknown. */
    readonly readAt: string | null;
    /** Reads the place again. */
    readonly refresh?: {
        readonly onRefresh: () => void;
        readonly busy: boolean;
        /** Where "Read again" is, shown beside the button while it runs. */
        readonly progress?: PlaceProgress | null;
    };
}

/** Where a group's "Read again" is: asked, queued on a worker, or being read. */
export type PlaceProgress =
    | { readonly kind: 'asking' }
    | { readonly kind: 'queued'; readonly worker: string | null }
    | { readonly kind: 'reading' };

/** A section of the page, in its fixed order. */
export type LibrarySection = 'landed' | 'repositories' | 'machines';

export const LIBRARY_SECTIONS: readonly LibrarySection[] = ['landed', 'repositories', 'machines'];

/** Groups with more items than this start folded to `SHOWN_FOLDED`. */
export const FOLD_OVER = 8;
export const SHOWN_FOLDED = 6;

/**
 * The rows of a group in their order: a pinned `CLAUDE.md` first, then by name (a nested
 * `CLAUDE.md` sorts by its folder).
 */
export function orderedRows(rows: readonly LibraryRow[]): LibraryRow[] {
    return [...rows].sort(
        (a, b) =>
            Number(b.pinned ?? false) - Number(a.pinned ?? false) ||
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
}

/** Whether a row matches a search, lowercase: its name, description and extra text. */
export function rowMatches(row: LibraryRow, needle: string): boolean {
    if (needle === '') return true;
    return `${row.name}\n${row.description}\n${row.searchText ?? ''}`
        .toLowerCase()
        .includes(needle);
}
