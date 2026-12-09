import type { Clock } from '@landed/kernel';
import { eq, inArray, sql } from 'drizzle-orm';
import type {
    SignInThrottle,
    SignInThrottleKey,
    SignInWait,
} from '../../domain/ports/sign-in-throttle';
import {
    EMAIL_FAILURE_LIMIT,
    FAILURE_WINDOW_SECONDS,
    IP_FAILURE_LIMIT,
    signInBackoff,
} from '../../domain/sign-in/sign-in-backoff';
import type { IdentityDatabase } from '../db/database';
import { signInThrottle } from '../db/schema';

const WINDOW_MS = FAILURE_WINDOW_SECONDS * 1000;

/** Where each count lives: one row per email hash and one per IP address. */
export const SignInThrottleKeyPrefix = {
    Email: 'email:',
    Ip: 'ip:',
} as const;

const emailKey = (emailHash: string) => `${SignInThrottleKeyPrefix.Email}${emailHash}`;
const ipKey = (ip: string) => `${SignInThrottleKeyPrefix.Ip}${ip}`;

/** One key's count as the clock sees it: nothing once its window has passed. */
interface LiveCount {
    readonly failures: number;
    readonly lastFailureAt: number;
    readonly waitEndsAt: number;
}

const NO_FAILURES: LiveCount = { failures: 0, lastFailureAt: 0, waitEndsAt: 0 };

type Row = typeof signInThrottle.$inferSelect;

function liveCount(row: Row | undefined, now: number): LiveCount {
    if (row === undefined || now >= row.forgetAt.getTime()) return NO_FAILURES;
    return {
        failures: row.failures,
        lastFailureAt: row.lastFailureAt.getTime(),
        waitEndsAt: row.waitEndsAt.getTime(),
    };
}

/** The row that stores `count` for `key`, with the instant it is forgotten at. */
function rowOf(key: string, { failures, lastFailureAt, waitEndsAt }: LiveCount): Row {
    return {
        key,
        failures,
        lastFailureAt: new Date(lastFailureAt),
        waitEndsAt: new Date(waitEndsAt),
        forgetAt: new Date(Math.max(lastFailureAt, waitEndsAt) + WINDOW_MS),
    };
}

/**
 * The `SignInThrottle` on Postgres: one row per email hash and per IP address with the
 * failures, the last failure's instant and the end of the wait. Each call runs in one
 * transaction that first takes an advisory lock on both keys (always in the same order), so
 * parallel attempts cannot pass the limit together. No raw email is stored. Every call
 * rejects when the database cannot be reached.
 */
export class DrizzleSignInThrottle implements SignInThrottle {
    constructor(
        private readonly db: IdentityDatabase,
        private readonly clock: Clock,
    ) {}

    attempt({ emailHash, ip }: SignInThrottleKey): Promise<SignInWait | null> {
        const keys = { email: emailKey(emailHash), ip: ipKey(ip) };
        return this.db.transaction(async (tx) => {
            const now = this.clock.now().getTime();
            const rows = await this.lockAndRead(tx, [keys.email, keys.ip]);
            const email = liveCount(rows.get(keys.email), now);
            const address = liveCount(rows.get(keys.ip), now);

            const remainingMs = Math.max(email.waitEndsAt, address.waitEndsAt) - now;
            if (remainingMs > 0) return { waitSeconds: Math.ceil(remainingMs / 1000) };

            const counted = (count: LiveCount, limit: number): LiveCount => {
                const failures = count.failures + 1;
                const waitMs = signInBackoff(failures, limit) * 1000;
                return { failures, lastFailureAt: now, waitEndsAt: now + waitMs };
            };
            await this.store(tx, [
                rowOf(keys.email, counted(email, EMAIL_FAILURE_LIMIT)),
                rowOf(keys.ip, counted(address, IP_FAILURE_LIMIT)),
            ]);
            // Counts whose window has passed are no longer read: drop them as we go, skipping
            // rows another attempt holds, so this never waits on one.
            await tx.execute(sql`
                delete from ${signInThrottle} where ${signInThrottle.key} in (
                    select ${signInThrottle.key} from ${signInThrottle}
                    where ${signInThrottle.forgetAt} <= ${new Date(now).toISOString()}
                    for update skip locked
                )`);
            return null;
        });
    }

    succeeded({ emailHash, ip }: SignInThrottleKey): Promise<void> {
        const keys = { email: emailKey(emailHash), ip: ipKey(ip) };
        return this.db.transaction(async (tx) => {
            const now = this.clock.now().getTime();
            const rows = await this.lockAndRead(tx, [keys.email, keys.ip]);
            // The email's failures and its wait are forgotten.
            await tx.delete(signInThrottle).where(eq(signInThrottle.key, keys.email));
            // The IP address gets this attempt back: one failure fewer, and its wait ends now
            // once the count is below the limit again.
            const address = liveCount(rows.get(keys.ip), now);
            if (address.failures === 0) return;
            const failures = address.failures - 1;
            const waitEndsAt =
                failures < IP_FAILURE_LIMIT
                    ? Math.min(address.waitEndsAt, now)
                    : address.waitEndsAt;
            await this.store(tx, [
                rowOf(keys.ip, { failures, lastFailureAt: address.lastFailureAt, waitEndsAt }),
            ]);
        });
    }

    /** Locks the keys for the rest of the transaction, in sorted order, and reads their rows. */
    private async lockAndRead(
        tx: IdentityDatabase,
        keys: readonly string[],
    ): Promise<Map<string, Row>> {
        for (const key of [...keys].sort()) {
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
        }
        const rows = await tx
            .select()
            .from(signInThrottle)
            .where(inArray(signInThrottle.key, [...keys]));
        return new Map(rows.map((row) => [row.key, row]));
    }

    private async store(tx: IdentityDatabase, rows: readonly Row[]): Promise<void> {
        await tx
            .insert(signInThrottle)
            .values([...rows])
            .onConflictDoUpdate({
                target: signInThrottle.key,
                set: {
                    failures: sql`excluded.failures`,
                    lastFailureAt: sql`excluded.last_failure_at`,
                    waitEndsAt: sql`excluded.wait_ends_at`,
                    forgetAt: sql`excluded.forget_at`,
                },
            });
    }
}
