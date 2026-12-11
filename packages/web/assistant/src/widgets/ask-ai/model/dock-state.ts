import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';

/** The side the panel docks at: the right by default, the bottom on request. */
export type DockSide = 'right' | 'bottom';

/** The panel's size on each side, in CSS px: what a person starts with and its bounds. */
export const DOCK_SIZE = {
    right: { initial: 440, min: 320, max: 900 },
    bottom: { initial: 340, min: 220, max: 800 },
} as const;

/** How far one arrow key moves the panel's edge, in CSS px. */
export const DOCK_STEP = 24;

/** What the panel remembers between pages and visits, per workspace. */
const DockState = z.object({
    open: z.boolean().catch(false),
    side: z.enum(['right', 'bottom']).catch('right'),
    sizes: z
        .object({
            right: z.number().catch(DOCK_SIZE.right.initial),
            bottom: z.number().catch(DOCK_SIZE.bottom.initial),
        })
        .catch({ right: DOCK_SIZE.right.initial, bottom: DOCK_SIZE.bottom.initial }),
    conversationId: z.string().nullable().catch(null),
});
export type DockState = z.infer<typeof DockState>;

const INITIAL: DockState = {
    open: false,
    side: 'right',
    sizes: { right: DOCK_SIZE.right.initial, bottom: DOCK_SIZE.bottom.initial },
    conversationId: null,
};

const storageKey = (workspaceId: string) => `landed.askAi.${workspaceId}`;

function read(workspaceId: string): DockState {
    try {
        const stored = window.localStorage.getItem(storageKey(workspaceId));
        if (stored === null) return INITIAL;
        const parsed = DockState.safeParse(JSON.parse(stored));
        return parsed.success ? parsed.data : INITIAL;
    } catch {
        return INITIAL;
    }
}

/** A size kept within its side's bounds and the window's. */
export function clampSize(side: DockSide, size: number): number {
    const bounds = DOCK_SIZE[side];
    const room =
        typeof window === 'undefined'
            ? bounds.max
            : Math.floor((side === 'right' ? window.innerWidth : window.innerHeight) * 0.7);
    return Math.round(Math.max(bounds.min, Math.min(size, bounds.max, Math.max(bounds.min, room))));
}

/**
 * Whether the panel is open, where, how big and which conversation it shows, kept in this
 * browser's storage, so it stays as it was across pages and reloads.
 */
export function useDockState(workspaceId: string) {
    const [state, setState] = useState<DockState>(() => read(workspaceId));

    useEffect(() => setState(read(workspaceId)), [workspaceId]);

    const change = useCallback(
        (update: (current: DockState) => DockState) => {
            setState((current) => {
                const next = update(current);
                try {
                    window.localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
                } catch {
                    // A browser that keeps nothing still shows the panel; it forgets it on reload.
                }
                return next;
            });
        },
        [workspaceId],
    );

    return { state, change };
}
