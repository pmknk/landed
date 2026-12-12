// Another domain's group of the workspace navigation, below the shell's own "Workspace" group
// (ADR 0017): the shell draws it, the domain fills it, so the shell never imports a domain.
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** A page below a navigation item, e.g. a project's "Settings". */
export interface NavigationSubItem {
    readonly label: string;
    readonly to: string;
    /** A small icon before the label. */
    readonly icon?: LucideIcon;
    /** A muted count at the end of the row, e.g. a worker's pages; 0 is not shown. */
    readonly count?: number;
}

/**
 * A worker's state as a dot before an item's label: green while online; hollow, with the label
 * greyed, while offline.
 */
export const NavigationItemStatus = { Online: 'online', Offline: 'offline' } as const;
export type NavigationItemStatus = (typeof NavigationItemStatus)[keyof typeof NavigationItemStatus];

/** One item of a navigation section, e.g. a project, with the pages below it. */
export interface NavigationItem {
    /** Stable across renders, e.g. the project's id. */
    readonly id: string;
    readonly label: string;
    /** Where the item itself leads. */
    readonly to: string;
    /** One or two characters on a coloured tile before the label, e.g. a project's initial. */
    readonly tile?: { readonly text: string; readonly tone: NavigationTileTone };
    /** An icon before the label, for an item with no tile, e.g. a page pinned to the workspace. */
    readonly icon?: LucideIcon;
    /** A dot before the label instead of a tile, e.g. a worker's online state. */
    readonly status?: NavigationItemStatus;
    /** Muted text at the end of the row, e.g. "offline". */
    readonly note?: string;
    /**
     * Something about the item that needs a person, e.g. "Needs a worker": a warning dot after
     * the label, and the link's description.
     */
    readonly attention?: string;
    /**
     * Something going on in the item now, e.g. "2 tickets running": a pulsing dot after the
     * label, and these words for screen readers.
     */
    readonly activity?: string;
    /** The pages below it, shown while the item is expanded; the first is usually `to`. */
    readonly subItems?: readonly NavigationSubItem[];
}

/** A tile's colours, from the design system's tile palette. */
export const NavigationTileTone = { One: 1, Two: 2, Three: 3, Four: 4 } as const;
export type NavigationTileTone = (typeof NavigationTileTone)[keyof typeof NavigationTileTone];

/** Each tile tone's colours, so a domain draws its items' tiles elsewhere as the navigation does. */
export const NAVIGATION_TILE_CLASS: Record<NavigationTileTone, string> = {
    1: 'bg-tile-1 text-tile-1-text',
    2: 'bg-tile-2 text-tile-2-text',
    3: 'bg-tile-3 text-tile-3-text',
    4: 'bg-tile-4 text-tile-4-text',
};

export interface NavigationSection {
    /** Stable across renders, e.g. `projects`. */
    readonly id: string;
    /** The section's heading, e.g. "Your projects". */
    readonly heading: string;
    /** A control at the end of the heading's row, e.g. an icon button that adds an item. */
    readonly action?: ReactNode;
    readonly items: readonly NavigationItem[];
    /** A muted link after the items, e.g. "All workers" with how many there are. */
    readonly footer?: { readonly label: string; readonly to: string; readonly count?: number };
    /** Hides the whole section while it has no item, e.g. "Workspace pages". */
    readonly hideWhenEmpty?: boolean;
}
