// Injection tokens for identity's ports, so the API binds each port to one adapter
// (nestjs-conventions §5). Plain symbols: this package does not depend on Nest.
export const USER_REPOSITORY = Symbol('identity.UserRepository');
export const SESSION_REPOSITORY = Symbol('identity.SessionRepository');
export const PASSWORD_HASHER = Symbol('identity.PasswordHasher');
export const SESSION_TOKENS = Symbol('identity.SessionTokens');
export const MEMBERSHIPS = Symbol('identity.Memberships');
export const IDENTITY_TRANSACTION = Symbol('identity.IdentityTransaction');
export const SIGN_IN_THROTTLE = Symbol('identity.SignInThrottle');
