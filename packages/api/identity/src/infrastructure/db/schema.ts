import {
    index,
    integer,
    pgEnum,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';
import { UserStatus } from '../../domain/user/user.aggregate';

// The identity context's tables only. Every instant is stored with its time zone and to
// the millisecond, so it reads back as the same UTC instant.

/** The unique index on the normalized email; a duplicate means `EmailAlreadyInUse`. */
export const USERS_EMAIL_UNIQUE = 'users_email_unique';

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

const USER_STATUSES = [
    UserStatus.Active,
    UserStatus.Disabled,
] as const satisfies readonly UserStatus[];

export const userStatus = pgEnum('user_status', USER_STATUSES);

export const users = pgTable(
    'users',
    {
        id: uuid('id').primaryKey(),
        /** The normalized email (trimmed, lower-cased). */
        email: text('email').notNull(),
        name: text('name').notNull(),
        status: userStatus('status').notNull(),
        /** Optimistic concurrency: each save checks the version it loaded and stores the next. */
        version: integer('version').notNull(),
    },
    (table) => [uniqueIndex(USERS_EMAIL_UNIQUE).on(table.email)],
);

/** At most one password credential per user, as an Argon2id PHC string. */
export const passwordCredentials = pgTable('password_credentials', {
    userId: uuid('user_id')
        .primaryKey()
        .references(() => users.id, { onDelete: 'cascade' }),
    passwordHash: text('password_hash').notNull(),
});

/** Signed-in browsers; only the hash of a session's token is stored. */
export const sessions = pgTable(
    'sessions',
    {
        id: uuid('id').primaryKey(),
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        tokenHash: text('token_hash').notNull(),
        createdAt: instant('created_at').notNull(),
        lastSeenAt: instant('last_seen_at').notNull(),
        idleExpiresAt: instant('idle_expires_at').notNull(),
        absoluteExpiresAt: instant('absolute_expires_at').notNull(),
        revokedAt: instant('revoked_at'),
        /** Optimistic concurrency; recording the last seen time does not bump it. */
        version: integer('version').notNull(),
    },
    (table) => [
        uniqueIndex('sessions_token_hash_unique').on(table.tokenHash),
        index('sessions_user_id_idx').on(table.userId),
        // A cleanup of ended sessions would find them by these two: a session's idle expiry
        // is never after its absolute expiry, so it ended at the earlier of them.
        index('sessions_idle_expires_at_idx').on(table.idleExpiresAt),
        index('sessions_revoked_at_idx').on(table.revokedAt),
    ],
);
