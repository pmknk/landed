import { useCallback, useEffect, useState, type RefObject } from 'react';

/** The settings panel beside the map, in CSS px: what a person starts with, and its smallest. */
export const SIDE_PANEL_WIDTH = { initial: 368, min: 320 } as const;

/** The narrowest map the panel leaves beside it, in CSS px. */
export const MIN_MAP_WIDTH = 360;

/** How far one arrow key moves the panel's edge, in CSS px. */
export const SIDE_PANEL_STEP = 24;

const STORAGE_KEY = 'landed.pipeline.sidePanelWidth';

function readStored(): number {
    try {
        const stored = Number(window.localStorage.getItem(STORAGE_KEY));
        return Number.isFinite(stored) && stored >= SIDE_PANEL_WIDTH.min
            ? Math.round(stored)
            : SIDE_PANEL_WIDTH.initial;
    } catch {
        return SIDE_PANEL_WIDTH.initial;
    }
}

/**
 * The width a person gave the settings panel beside the map, kept in this browser's storage so
 * every map (a project's pipeline, a flow) opens with it, and `reset` back to the first width.
 */
export function useSidePanelWidth() {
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
        setWidth(SIDE_PANEL_WIDTH.initial);
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch {
            // Nothing kept, nothing to forget.
        }
    }, []);
    return { width, change, reset };
}

/** The element's width in CSS px, following its resizes; 0 until it is laid out. */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const element = ref.current;
        if (element === null) return;
        setWidth(element.getBoundingClientRect().width);
        const observer = new ResizeObserver(([entry]) => {
            if (entry) setWidth(entry.contentRect.width);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
}

/**
 * The panel's largest width in a row `rowWidth` wide: what leaves the map `MIN_MAP_WIDTH`, and
 * never below the smallest width. Before the row is laid out, the stored width stands.
 */
export function sidePanelMax(rowWidth: number, stored: number): number {
    if (rowWidth <= 0) return Math.max(SIDE_PANEL_WIDTH.min, stored);
    return Math.max(SIDE_PANEL_WIDTH.min, Math.floor(rowWidth - MIN_MAP_WIDTH));
}
