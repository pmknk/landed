import type { EmailAddress } from '../user/email-address';
import type { User } from '../user/user.aggregate';

/** Stores users; no two users share a normalized email. */
export interface UserRepository {
    /**
     * Stores a copy of a new user at version 1. Rejects with `EmailAlreadyInUse` when another
     * user has the same email, and rejects when a user with its id is stored already.
     */
    add(user: User): Promise<void>;

    /**
     * Stores the user's changes at the next version, all or nothing. Rejects with
     * `ConcurrencyError` when the stored version is no longer the one it was loaded at.
     */
    save(user: User): Promise<void>;

    get(id: string): Promise<User | null>;

    findByEmail(email: EmailAddress): Promise<User | null>;
}
