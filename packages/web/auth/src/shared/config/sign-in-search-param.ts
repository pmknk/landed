// The names of `/sign-in`'s search params. Here, not with the page's search schema, because
// `features/session-expiry` builds the sign-in link too.
export const SignInSearchParam = { ReturnTo: 'returnTo', Error: 'error' } as const;
export type SignInSearchParam = (typeof SignInSearchParam)[keyof typeof SignInSearchParam];
