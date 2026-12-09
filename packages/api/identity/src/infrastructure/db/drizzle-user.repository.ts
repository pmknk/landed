import { and, eq } from 'drizzle-orm';
import { EmailAddress } from '../../domain/user/email-address';
import {
    ConcurrencyError,
    EmailAlreadyInUse,
    InvalidPasswordHash,
} from '../../domain/identity.errors';
import { PasswordHash } from '../../domain/user/password-hash';
import type { UserRepository } from '../../domain/ports/user.repository';
import { User } from '../../domain/user/user.aggregate';
import type { IdentityDatabase } from './database';
import { USERS_EMAIL_UNIQUE, passwordCredentials, users } from './schema';

type Transaction = Parameters<Parameters<IdentityDatabase['transaction']>[0]>[0];
type UserRow = typeof users.$inferSelect;
type PasswordCredentialRow = typeof passwordCredentials.$inferSelect;

/** One user as the rows of its two tables. */
interface UserRows {
    readonly user: UserRow;
    readonly credential: PasswordCredentialRow | null;
}

const UNIQUE_VIOLATION = '23505';

/**
 * The index a duplicate key was refused by, however Drizzle wrapped the Postgres error;
 * `null` when the error is not a unique violation.
 */
function violatedUniqueIndex(error: unknown): string | null {
    for (let current = error; current instanceof Error; current = current.cause) {
        if ('code' in current && current.code === UNIQUE_VIOLATION) {
            return 'constraint' in current && typeof current.constraint === 'string'
                ? current.constraint
                : null;
        }
    }
    return null;
}

/** The domain error for a unique index; any other error is rethrown as it is. */
function toDomainError(error: unknown): unknown {
    return violatedUniqueIndex(error) === USERS_EMAIL_UNIQUE ? new EmailAlreadyInUse() : error;
}

/**
 * The stored PHC string as a `PasswordHash`; `null` when it is one `PasswordHash` refuses
 * (outside Argon2's limits or the caps), so no password can match it. Such a user signs in
 * like one with no password credential (the dummy hash is verified) instead of failing the
 * request.
 */
function usableHash(stored: string): PasswordHash | null {
    try {
        return PasswordHash.parse(stored);
    } catch (error) {
        if (error instanceof InvalidPasswordHash) return null;
        throw error;
    }
}

function toDomain(row: UserRow, credential: PasswordCredentialRow | undefined): User {
    return User.restore({
        id: row.id,
        email: EmailAddress.parse(row.email),
        name: row.name,
        status: row.status,
        passwordHash: credential === undefined ? null : usableHash(credential.passwordHash),
        version: row.version,
    });
}

function toRows(user: User, version: number): UserRows {
    return {
        user: {
            id: user.id,
            email: user.email.value,
            name: user.name,
            status: user.status,
            version,
        },
        credential:
            user.passwordHash === null
                ? null
                : { userId: user.id, passwordHash: user.passwordHash.toString() },
    };
}

/**
 * Stores users in Postgres: the user row and its password credential, written together in
 * one transaction. A save moves the stored version from `user.version` to the next one, or is
 * refused with `ConcurrencyError`. It writes through the database or a transaction.
 */
export class DrizzleUserRepository implements UserRepository {
    constructor(private readonly db: IdentityDatabase) {}

    async add(user: User): Promise<void> {
        const rows = toRows(user, 1);
        try {
            await this.db.transaction(async (tx) => {
                await tx.insert(users).values(rows.user);
                await this.insertCredential(tx, rows);
            });
        } catch (error) {
            throw toDomainError(error);
        }
    }

    async save(user: User): Promise<void> {
        const rows = toRows(user, user.version + 1);
        try {
            await this.db.transaction(async (tx) => {
                await this.bumpVersion(tx, user.version, rows.user);
                await tx.delete(passwordCredentials).where(eq(passwordCredentials.userId, user.id));
                await this.insertCredential(tx, rows);
            });
        } catch (error) {
            throw toDomainError(error);
        }
    }

    async get(id: string): Promise<User | null> {
        const [row] = await this.db.select().from(users).where(eq(users.id, id));
        return row === undefined ? null : this.load(row);
    }

    async findByEmail(email: EmailAddress): Promise<User | null> {
        const [row] = await this.db.select().from(users).where(eq(users.email, email.value));
        return row === undefined ? null : this.load(row);
    }

    private async load(row: UserRow): Promise<User> {
        const [credential] = await this.db
            .select()
            .from(passwordCredentials)
            .where(eq(passwordCredentials.userId, row.id));
        return toDomain(row, credential);
    }

    private async insertCredential(tx: Transaction, rows: UserRows): Promise<void> {
        if (rows.credential !== null) {
            await tx.insert(passwordCredentials).values(rows.credential);
        }
    }

    /** Writes the user row only if it is still at the version it was loaded at. */
    private async bumpVersion(tx: Transaction, loadedVersion: number, row: UserRow): Promise<void> {
        const updated = await tx
            .update(users)
            .set({
                email: row.email,
                name: row.name,
                status: row.status,
                version: row.version,
            })
            .where(and(eq(users.id, row.id), eq(users.version, loadedVersion)))
            .returning({ id: users.id });
        if (updated.length === 0) throw new ConcurrencyError();
    }
}
