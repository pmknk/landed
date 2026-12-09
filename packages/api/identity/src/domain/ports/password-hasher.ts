import type { PasswordHash } from '../user/password-hash';

/** The most UTF-8 bytes a password may have. */
export const MAX_PASSWORD_BYTES = 1024;

/**
 * Hashes and verifies passwords. Every method rejects with `PasswordTooLong` when the
 * password is longer than `MAX_PASSWORD_BYTES`, before any hash runs.
 */
export interface PasswordHasher {
    /** Hashes the password exactly as given, with a fresh salt and the current parameters. */
    hash(password: string): Promise<PasswordHash>;

    /**
     * Whether the password matches the stored hash; `false`, never a rejection, when the
     * stored value is not a valid hash (`PasswordHash.parse` refuses it).
     */
    verify(password: string, stored: PasswordHash | string): Promise<boolean>;

    /** Verifies against a dummy hash and always fails, taking as long as `verify`. */
    verifyDummy(password: string): Promise<false>;
}
