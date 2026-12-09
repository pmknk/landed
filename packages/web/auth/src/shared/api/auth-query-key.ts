/** The segments of the auth package's query and mutation keys; every one is keyed under `All`. */
export const AuthQueryKey = {
    All: 'auth',
    Config: 'config',
    CurrentSession: 'current-session',
    SignIn: 'sign-in',
    SignUp: 'sign-up',
    SignOut: 'sign-out',
} as const;
export type AuthQueryKey = (typeof AuthQueryKey)[keyof typeof AuthQueryKey];

/** The root of every auth query key, to invalidate or remove them all at once. */
export const AUTH_QUERY_ROOT = [AuthQueryKey.All] as const;

/**
 * The sign-in mutation's key: its 401s are refusals, never an ended session (R21). Here, not
 * in `features/sign-in`, because `features/session-expiry` must know it too.
 */
export const SIGN_IN_MUTATION_KEY = [...AUTH_QUERY_ROOT, AuthQueryKey.SignIn] as const;

/**
 * The sign-up mutation's key: its refusals are the form's to show, never an ended session.
 * Here, not in `features/sign-up`, because `features/session-expiry` must know it too.
 */
export const SIGN_UP_MUTATION_KEY = [...AUTH_QUERY_ROOT, AuthQueryKey.SignUp] as const;

/**
 * The sign-out mutation's key: its 401s mean there is no session left to end, which
 * SignOutButton treats as signed out, never as an ended session with a notice. Here, not in
 * `features/sign-out`, because `features/session-expiry` must know it too.
 */
export const SIGN_OUT_MUTATION_KEY = [...AUTH_QUERY_ROOT, AuthQueryKey.SignOut] as const;
