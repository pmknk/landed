import type { Session } from '../session/session.aggregate';
import type { UserStatus } from '../user/user.aggregate';

/** A session with its user's status, read together so checking a session is one read. */
export interface SessionWithUserStatus {
    readonly session: Session;
    readonly userStatus: UserStatus;
}

/** Stores sessions, found only by the hash of their token. */
export interface SessionRepository {
    /** Stores a new session at version 1. */
    add(session: Session): Promise<void>;

    /**
     * Stores the session's changes at the next version; rejects with `ConcurrencyError`
     * when the stored version is no longer the one it was loaded at.
     */
    save(session: Session): Promise<void>;

    /**
     * Writes only the last seen time (and what follows from it), without checking or
     * bumping the version, so a use never makes a concurrent revoke stale.
     */
    recordLastSeen(session: Session): Promise<void>;

    findByTokenHash(tokenHash: string): Promise<Session | null>;

    /** The session with this token hash and its user's status, in one read; null when none. */
    findWithUserStatusByTokenHash(tokenHash: string): Promise<SessionWithUserStatus | null>;
}
