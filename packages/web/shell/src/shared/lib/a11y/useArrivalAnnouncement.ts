import { useLocation, useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useAnnounce, type AnnounceOptions } from './useAnnounce';

/** What a history entry's state holds under `key`. */
function stateValue(state: object, key: string): unknown {
    return (state as Readonly<Record<string, unknown>>)[key];
}

/**
 * Says, once, that the reader has just arrived from an action ("Project Shop created") when the
 * current history entry's state holds `key`: `message(value)` goes to the root layout's polite
 * region as soon as it returns text (it may wait for data), then the entry's state is replaced
 * without `key` — same address, no new entry — so a reload or Back says nothing. `options`
 * may ask for a snackbar too.
 */
export function useArrivalAnnouncement(
    key: string,
    message: (value: unknown) => string | undefined,
    options?: AnnounceOptions,
): void {
    const router = useRouter();
    const announce = useAnnounce();
    const value = useLocation({ select: (location) => stateValue(location.state, key) });
    const text = value === undefined ? undefined : message(value);
    // Said on this entry already, while the router may still show the state not yet replaced.
    const said = useRef(false);
    const snackbar = options?.snackbar;

    useEffect(() => {
        if (value === undefined) {
            said.current = false;
            return;
        }
        if (said.current || text === undefined) return;
        said.current = true;
        announce(text, snackbar === undefined ? undefined : { snackbar });
        const { history } = router;
        const state: Record<string, unknown> = { ...history.location.state };
        delete state[key];
        history.replace(history.location.href, state);
    }, [announce, key, router, snackbar, text, value]);
}
