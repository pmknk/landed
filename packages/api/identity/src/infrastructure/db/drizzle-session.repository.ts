import type { Clock } from '@landed/kernel';
import { and, eq } from 'drizzle-orm';
import { ConcurrencyError } from '../../domain/identity.errors';
import type {
    SessionRepository,
    SessionWithUserStatus,
} from '../../domain/ports/session.repository';
import { Session } from '../../domain/session/session.aggregate';
import type { IdentityDatabase } from './database';
import { sessions, users } from './schema';

type SessionRow = typeof sessions.$inferSelect;

function toRow(session: Session, version: number): SessionRow {
    return {
        id: session.id,
        userId: session.userId,
        tokenHash: session.tokenHash,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        idleExpiresAt: session.idleExpiresAt,
        absoluteExpiresAt: session.absoluteExpiresAt,
        revokedAt: session.revokedAt,
        version,
    };
}

/**
 * Stores sessions in Postgres, found only by their token hash. A save moves the stored
 * version from `session.version` to the next one, or is refused with `ConcurrencyError`;
 * recording the last seen time leaves the version alone. Loaded sessions read their status
 * from the clock this repository is given. It writes through the database or a transaction.
 */
export class DrizzleSessionRepository implements SessionRepository {
    constructor(
        private readonly db: IdentityDatabase,
        private readonly clock: Clock,
    ) {}

    async add(session: Session): Promise<void> {
        await this.db.insert(sessions).values(toRow(session, 1));
    }

    async save(session: Session): Promise<void> {
        const row = toRow(session, session.version + 1);
        const updated = await this.db
            .update(sessions)
            .set({
                lastSeenAt: row.lastSeenAt,
                idleExpiresAt: row.idleExpiresAt,
                revokedAt: row.revokedAt,
                version: row.version,
            })
            .where(and(eq(sessions.id, session.id), eq(sessions.version, session.version)))
            .returning({ id: sessions.id });
        if (updated.length === 0) throw new ConcurrencyError();
    }

    async recordLastSeen(session: Session): Promise<void> {
        await this.db
            .update(sessions)
            .set({ lastSeenAt: session.lastSeenAt, idleExpiresAt: session.idleExpiresAt })
            .where(eq(sessions.id, session.id));
    }

    async findByTokenHash(tokenHash: string): Promise<Session | null> {
        const [row] = await this.db
            .select()
            .from(sessions)
            .where(eq(sessions.tokenHash, tokenHash));
        return row === undefined ? null : this.toDomain(row);
    }

    /** One query: the session joined with its user's status. */
    async findWithUserStatusByTokenHash(tokenHash: string): Promise<SessionWithUserStatus | null> {
        const [row] = await this.db
            .select({ session: sessions, userStatus: users.status })
            .from(sessions)
            .innerJoin(users, eq(users.id, sessions.userId))
            .where(eq(sessions.tokenHash, tokenHash));
        return row === undefined
            ? null
            : { session: this.toDomain(row.session), userStatus: row.userStatus };
    }

    private toDomain(row: SessionRow): Session {
        return Session.restore({
            id: row.id,
            userId: row.userId,
            tokenHash: row.tokenHash,
            createdAt: row.createdAt,
            lastSeenAt: row.lastSeenAt,
            revokedAt: row.revokedAt,
            version: row.version,
            clock: this.clock,
        });
    }
}
