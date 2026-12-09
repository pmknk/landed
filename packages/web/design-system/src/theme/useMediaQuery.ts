import { useCallback, useSyncExternalStore } from 'react';

function matches(query: string): boolean {
    try {
        return window.matchMedia(query).matches;
    } catch {
        return false; // no matchMedia (a locked-down embedded browser): the query never matches
    }
}

/** Whether the media query matches, updating live when the result changes. */
export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (onChange: () => void) => {
            try {
                const list = window.matchMedia(query);
                list.addEventListener('change', onChange);
                return () => list.removeEventListener('change', onChange);
            } catch {
                return () => undefined;
            }
        },
        [query],
    );
    return useSyncExternalStore(
        subscribe,
        () => matches(query),
        () => false,
    );
}
