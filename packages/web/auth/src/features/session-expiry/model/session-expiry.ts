// What the app does when a request finds no session (R8, R21; TRD Flow: session ends): a 401
// `SessionExpired` means the session ended while in use, a 401 without a code means the
// browser holds none. Either way the client cache is cleared and the person goes to sign in,
// with the page they were on as `returnTo` and, for an ended session, the notice.
import { matchMutation, type QueryClient } from '@tanstack/react-query';
import type { AnyRouter, ParsedLocation } from '@tanstack/react-router';
import { AuthErrorCode } from '@landed/contracts';
import { SessionEnd, sessionEndOf } from '../../../entities/session';
import {
    SIGN_IN_MUTATION_KEY,
    SIGN_OUT_MUTATION_KEY,
    SIGN_UP_MUTATION_KEY,
} from '../../../shared/api/auth-query-key';
import { AuthPath } from '../../../shared/config/auth-path';
import { SignInSearchParam } from '../../../shared/config/sign-in-search-param';

/**
 * The sign-in page a person goes to from `from` once the session has ended: `returnTo` is
 * where they were, path and search; an ended session adds the notice. It replaces the page
 * that needs the session, so going back does not open it again.
 */
export function signInAfter(end: SessionEnd, from: Pick<ParsedLocation, 'pathname' | 'searchStr'>) {
    const returnTo = `${from.pathname}${from.searchStr}`;
    return {
        to: AuthPath.SignIn,
        search:
            end === SessionEnd.Expired
                ? {
                      [SignInSearchParam.Error]: AuthErrorCode.enum.SessionExpired,
                      [SignInSearchParam.ReturnTo]: returnTo,
                  }
                : { [SignInSearchParam.ReturnTo]: returnTo },
        replace: true,
    } as const;
}

/** Mutations whose 401s their own code answers: they are never an ended session. */
const OWN_401_MUTATION_KEYS = [SIGN_IN_MUTATION_KEY, SIGN_UP_MUTATION_KEY, SIGN_OUT_MUTATION_KEY];

/** The pages a person without a session may be on: there is nowhere else to send them. */
const PUBLIC_PATHS: readonly string[] = [AuthPath.SignIn, AuthPath.SignUp];

/**
 * Watches every query and mutation of `queryClient` and sends the person to sign in when one
 * finds the session ended or absent. The sign-in and sign-up requests' refusals are their
 * forms' to show; the sign-out request's mean the person is already signed out, and its button goes
 * to the plain sign-in page (criterion 8). On the sign-in and sign-up pages there is nowhere
 * else to go. Returns the unsubscribe.
 */
export function watchSessionEnd(queryClient: QueryClient, router: AnyRouter): () => void {
    function onFailure(error: unknown): void {
        const end = sessionEndOf(error);
        const from = router.latestLocation;
        if (!end || PUBLIC_PATHS.includes(from.pathname)) return;
        queryClient.clear();
        void router.navigate(signInAfter(end, from));
    }

    const stopQueries = queryClient.getQueryCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'error') {
            onFailure(event.action.error);
        }
    });
    const stopMutations = queryClient.getMutationCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'error') return;
        const { mutation } = event;
        if (OWN_401_MUTATION_KEYS.some((mutationKey) => matchMutation({ mutationKey }, mutation))) {
            return;
        }
        onFailure(event.action.error);
    });

    return () => {
        stopQueries();
        stopMutations();
    };
}
