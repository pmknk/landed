import { useCallback, useEffect, useState } from 'react';

/** Reads the element to focus once the next render is on screen. */
type FocusTarget = () => HTMLElement | null | undefined;

/**
 * Moves focus after the next render, to an element that render may only just show (a new row, an
 * error, an alert): `focusAfterRender(() => ref.current)`.
 */
export function useFocusAfterRender(): (target: FocusTarget) => void {
    const [pending, setPending] = useState<{ readonly target: FocusTarget } | null>(null);

    useEffect(() => {
        if (!pending) return;
        pending.target()?.focus();
        setPending(null);
    }, [pending]);

    return useCallback((target: FocusTarget) => setPending({ target }), []);
}
