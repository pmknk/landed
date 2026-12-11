import { useCallback, useState } from 'react';

/** The workspace navigation's width on wide windows, in CSS px. */
export const NAVIGATION_WIDTH = { initial: 248, min: 200, max: 360, step: 16 } as const;

const STORAGE_KEY = 'landed.navigation.width';

function readStored(): number {
    try {
        const stored = Number(window.localStorage.getItem(STORAGE_KEY));
        return Number.isFinite(stored) &&
            stored >= NAVIGATION_WIDTH.min &&
            stored <= NAVIGATION_WIDTH.max
            ? Math.round(stored)
            : NAVIGATION_WIDTH.initial;
    } catch {
        return NAVIGATION_WIDTH.initial;
    }
}

/** The width a person gave the navigation, kept in this browser; `reset` for the first one. */
export function useNavigationWidth() {
    const [width, setWidth] = useState(readStored);
    const change = useCallback((next: number) => {
        setWidth(next);
        try {
            window.localStorage.setItem(STORAGE_KEY, String(next));
        } catch {
            // A browser that keeps nothing still resizes; it forgets the width on reload.
        }
    }, []);
    const reset = useCallback(() => {
        setWidth(NAVIGATION_WIDTH.initial);
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch {
            // Nothing kept, nothing to forget.
        }
    }, []);
    return { width, change, reset };
}
