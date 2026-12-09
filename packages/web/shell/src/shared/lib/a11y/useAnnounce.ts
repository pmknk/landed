import type { SnackbarVariant } from '@landed/design-system';
import { createContext, useContext } from 'react';

export interface AnnounceOptions {
    /**
     * Also show the message on screen as a snackbar of this kind: for the outcome of an action
     * the reader took ("Template saved", "Couldn't sign out"). Left out, only screen readers
     * hear it, e.g. for a step change the page already shows.
     */
    readonly snackbar?: SnackbarVariant;
}

/** Puts a message in the root layout's polite live region, and maybe in a snackbar. */
export type Announce = (message: string, options?: AnnounceOptions) => void;

/** Provided by RootLayout, which owns the one `role="status"` region of the app. */
export const AnnounceContext = createContext<Announce | null>(null);

/** Lets a feature tell the reader about a change, e.g. "Signed out". */
export function useAnnounce(): Announce {
    const announce = useContext(AnnounceContext);
    if (!announce) throw new Error('useAnnounce() must be used inside RootLayout.');
    return announce;
}
