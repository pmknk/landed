import type { DomainEvent } from '@landed/kernel';

/** A new user created their account with a password. */
export class UserSignedUp implements DomainEvent {
    constructor(
        readonly userId: string,
        readonly occurredAt: Date,
    ) {}
}

/** A session was started for a user who proved who they are. */
export class UserSignedIn implements DomainEvent {
    constructor(
        readonly userId: string,
        readonly sessionId: string,
        readonly occurredAt: Date,
    ) {}
}

/** A user ended their session by signing out. */
export class UserSignedOut implements DomainEvent {
    constructor(
        readonly userId: string,
        readonly sessionId: string,
        readonly occurredAt: Date,
    ) {}
}

/** Why a sign-in was refused; the same names as the errors it was refused with. */
export const SignInFailureReason = {
    InvalidCredentials: 'InvalidCredentials',
    AccountDisabled: 'AccountDisabled',
} as const;
export type SignInFailureReason = (typeof SignInFailureReason)[keyof typeof SignInFailureReason];

/** A sign-in was refused; `userId` is set only when the email belongs to a user. */
export class SignInFailed implements DomainEvent {
    constructor(
        readonly reason: SignInFailureReason,
        readonly userId: string | null,
        readonly occurredAt: Date,
    ) {}
}

export type IdentityEvent = UserSignedUp | UserSignedIn | UserSignedOut | SignInFailed;
