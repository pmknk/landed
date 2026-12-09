import { DomainError } from '@landed/kernel';

/** A stored value is not a well-formed Argon2id PHC string. */
export class InvalidPasswordHash extends DomainError {
    override readonly name = 'InvalidPasswordHash';

    constructor() {
        super('The stored value is not a valid Argon2id password hash.');
    }
}

/** A password is longer than the most bytes a password may have. */
export class PasswordTooLong extends DomainError {
    override readonly name = 'PasswordTooLong';

    constructor() {
        super('The password is longer than 1024 UTF-8 bytes.');
    }
}

/** A value is not an email address the shared `EmailAddress` schema accepts. */
export class InvalidEmailAddress extends DomainError {
    override readonly name = 'InvalidEmailAddress';

    constructor() {
        super('The value is not a valid email address.');
    }
}

/** A user's name is empty or longer than `MAX_USER_NAME_LENGTH` characters after trimming. */
export class InvalidUserName extends DomainError {
    override readonly name = 'InvalidUserName';

    constructor() {
        super("A user's name must have 1 to 100 characters.");
    }
}

/** Another user already has this normalized email. */
export class EmailAlreadyInUse extends DomainError {
    override readonly name = 'EmailAlreadyInUse';

    constructor() {
        super('The email already belongs to a user.');
    }
}

/** The deployment does not allow creating an account (`LANDED_SIGNUP=off`). */
export class SignUpClosed extends DomainError {
    override readonly name = 'SignUpClosed';

    constructor() {
        super('Creating an account is not allowed.');
    }
}

/** Why a session can be neither used nor revoked: the state it ended in. */
export const SessionRefusal = {
    Expired: 'expired',
    Revoked: 'revoked',
} as const;
export type SessionRefusal = (typeof SessionRefusal)[keyof typeof SessionRefusal];

/** A session has ended, so it can be neither used nor revoked. */
export class SessionRefused extends DomainError {
    override readonly name = 'SessionRefused';

    constructor(readonly reason: SessionRefusal) {
        super(`The session is ${reason}.`);
    }
}

/**
 * The session is unknown, revoked or expired, or its user is disabled: one answer for every
 * way a session ends.
 */
export class SessionExpired extends DomainError {
    override readonly name = 'SessionExpired';

    constructor() {
        super('The session has ended.');
    }
}

/** The aggregate changed since it was loaded, so this save would overwrite that change. */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('It was changed by someone else; load it again and retry.');
    }
}

/** The email or password is wrong, or the user has no password: one answer for all three. */
export class InvalidCredentials extends DomainError {
    override readonly name = 'InvalidCredentials';

    constructor() {
        super('The email or password is incorrect.');
    }
}

/** The right password was given for a disabled user. */
export class AccountDisabled extends DomainError {
    override readonly name = 'AccountDisabled';

    constructor() {
        super('The user is disabled.');
    }
}

/** Too many failed sign-ins for this email or from this IP address: wait before trying again. */
export class SignInThrottled extends DomainError {
    override readonly name = 'SignInThrottled';

    constructor(readonly waitSeconds: number) {
        super(`Too many failed sign-ins; try again in ${waitSeconds} seconds.`);
    }
}

/** Failed sign-ins cannot be counted right now, so no sign-in is let through. */
export class SignInUnavailable extends DomainError {
    override readonly name = 'SignInUnavailable';

    constructor(options?: ErrorOptions) {
        super('Sign-in is unavailable right now.', options);
    }
}
