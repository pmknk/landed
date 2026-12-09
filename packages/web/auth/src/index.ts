// @landed/web-auth: what the app's routes and router may import from the auth package.
export { authConfigQueries, useAuthConfig } from './entities/auth-config';
export { sessionEndOf, sessionQueries, useCurrentSession } from './entities/session';
export { signInAfter, watchSessionEnd } from './features/session-expiry';
// For apps/web only, to fill other domains' slots (ADR 0017); other packages may not import it (ADR 0016).
export { SignOutButton, SignOutButtonVariant, type SignOutButtonProps } from './features/sign-out';
export { landingPath, SignInPage, SignInSearch, type SignInPageProps } from './pages/sign-in';
export { SignUpPage, type SignUpPageProps } from './pages/sign-up';
export { AUTH_NAMESPACE, authMessages } from './shared/i18n/auth-messages';
