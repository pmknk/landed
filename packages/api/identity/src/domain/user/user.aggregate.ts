import type { Clock } from '@landed/kernel';
import { MAX_USER_NAME_LENGTH } from '@landed/contracts';
import type { EmailAddress } from './email-address';
import { InvalidUserName } from '../identity.errors';
import { UserSignedUp, type IdentityEvent } from '../identity.events';
import type { PasswordHash } from './password-hash';

export const UserStatus = { Active: 'active', Disabled: 'disabled' } as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

/** Everything a user holds, as it is stored. */
interface UserState {
    readonly id: string;
    readonly email: EmailAddress;
    readonly name: string;
    readonly status: UserStatus;
    /** Null when the stored hash cannot be used: no password matches such a user. */
    readonly passwordHash: PasswordHash | null;
    readonly version: number;
}

/** A person who can sign in with their email and password. */
export class User {
    readonly id: string;
    readonly email: EmailAddress;
    readonly name: string;
    private _status: UserStatus;
    private _passwordHash: PasswordHash | null;
    private readonly _version: number;
    private events: IdentityEvent[] = [];

    private constructor(props: UserState) {
        this.id = props.id;
        this.email = props.email;
        this.name = props.name;
        this._status = props.status;
        this._passwordHash = props.passwordHash;
        this._version = props.version;
    }

    /**
     * A new, active user who signed up with a password; records `UserSignedUp` at the clock's
     * time. Throws `InvalidUserName` unless the trimmed name has 1 to `MAX_USER_NAME_LENGTH`
     * characters.
     */
    static create(props: {
        id: string;
        email: EmailAddress;
        name: string;
        passwordHash: PasswordHash;
        clock: Clock;
    }): User {
        const name = props.name.trim();
        if (name.length === 0 || name.length > MAX_USER_NAME_LENGTH) {
            throw new InvalidUserName();
        }
        const user = new User({
            id: props.id,
            email: props.email,
            name,
            status: UserStatus.Active,
            passwordHash: props.passwordHash,
            version: 0,
        });
        user.events.push(new UserSignedUp(props.id, props.clock.now()));
        return user;
    }

    /**
     * A user as it was stored, at the version its last write stored. No rule is checked:
     * the stored state was valid when it was saved.
     */
    static restore(props: UserState): User {
        return new User(props);
    }

    /** The version this user was loaded at; 0 for a user not stored yet. */
    get version(): number {
        return this._version;
    }

    get status(): UserStatus {
        return this._status;
    }

    get passwordHash(): PasswordHash | null {
        return this._passwordHash;
    }

    /** Replaces the password hash, e.g. with one made with the current parameters (a rehash). */
    replacePasswordHash(hash: PasswordHash): void {
        this._passwordHash = hash;
    }

    /** A disabled user keeps their email and password, but can neither sign in nor use a session. */
    disable(): void {
        this._status = UserStatus.Disabled;
    }

    /** The events recorded since the last pull. */
    pullEvents(): IdentityEvent[] {
        const out = this.events;
        this.events = [];
        return out;
    }
}
