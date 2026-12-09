import type { Clock } from '@landed/kernel';
import { SessionRefusal, SessionRefused } from '../identity.errors';
import { UserSignedIn, UserSignedOut, type IdentityEvent } from '../identity.events';
import type { SessionTokens } from '../ports/session-tokens';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// 12 h idle, 7 days absolute, `lastSeenAt` written at most once a minute.
const IDLE_TIMEOUT_MS = 12 * HOUR_MS;
const ABSOLUTE_LIFETIME_MS = 7 * DAY_MS;
const LAST_SEEN_RESOLUTION_MS = MINUTE_MS;

export const SessionStatus = {
    Active: 'active',
    Expired: SessionRefusal.Expired,
    Revoked: SessionRefusal.Revoked,
} as const;
export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];

/** Everything a session holds, as it is stored; its expiries follow from these. */
interface SessionState {
    readonly id: string;
    readonly userId: string;
    readonly tokenHash: string;
    readonly createdAt: Date;
    readonly lastSeenAt: Date;
    readonly revokedAt: Date | null;
    readonly version: number;
}

/**
 * A signed-in browser. It keeps only the hash of its token. Its status is read from the
 * clock: it is expired from the instant its idle or absolute expiry is reached, and
 * revoked wins over expired.
 */
export class Session {
    readonly id: string;
    readonly userId: string;
    readonly tokenHash: string;
    /** The version this session was loaded at; 0 for a session not stored yet. */
    readonly version: number;
    private events: IdentityEvent[] = [];
    // Instants are kept as epoch milliseconds and handed out as fresh `Date`s, so a caller
    // cannot move an expiry by mutating a date it was given.
    private readonly createdAtMs: number;
    private lastSeenAtMs: number;
    private revokedAtMs: number | null;

    private constructor(
        state: SessionState,
        private readonly clock: Clock,
    ) {
        this.id = state.id;
        this.userId = state.userId;
        this.tokenHash = state.tokenHash;
        this.version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.lastSeenAtMs = state.lastSeenAt.getTime();
        this.revokedAtMs = state.revokedAt?.getTime() ?? null;
    }

    /** Starts a session now; the token is returned here once and never kept. */
    static start(props: { id: string; userId: string; tokens: SessionTokens; clock: Clock }): {
        session: Session;
        token: string;
    } {
        const token = props.tokens.issue();
        const now = props.clock.now();
        const session = new Session(
            {
                id: props.id,
                userId: props.userId,
                tokenHash: props.tokens.hash(token),
                createdAt: now,
                lastSeenAt: now,
                revokedAt: null,
                version: 0,
            },
            props.clock,
        );
        session.events.push(new UserSignedIn(props.userId, props.id, now));
        return { session, token };
    }

    /**
     * A session as it was stored, at the version its last write stored; its status is read
     * from the clock it is given. No rule is checked and no event is recorded.
     */
    static restore({ clock, ...state }: SessionState & { clock: Clock }): Session {
        return new Session(state, clock);
    }

    get createdAt(): Date {
        return new Date(this.createdAtMs);
    }

    get lastSeenAt(): Date {
        return new Date(this.lastSeenAtMs);
    }

    get revokedAt(): Date | null {
        return this.revokedAtMs === null ? null : new Date(this.revokedAtMs);
    }

    get absoluteExpiresAt(): Date {
        return new Date(this.absoluteExpiresAtMs);
    }

    /** 12 hours after the last recorded use, never past the absolute expiry. */
    get idleExpiresAt(): Date {
        return new Date(this.idleExpiresAtMs);
    }

    get status(): SessionStatus {
        return this.statusAt(this.clock.now());
    }

    /**
     * Records a use of an active session. Returns whether `lastSeenAt` moved, which needs
     * at least a minute since the last recorded use, so the caller can skip the write.
     */
    use(): boolean {
        const now = this.activeNow();
        if (now.getTime() - this.lastSeenAtMs < LAST_SEEN_RESOLUTION_MS) {
            return false;
        }
        this.lastSeenAtMs = now.getTime();
        return true;
    }

    /** Ends an active session (sign-out). Returns when it ended. */
    revoke(): Date {
        const now = this.activeNow();
        this.revokedAtMs = now.getTime();
        this.events.push(new UserSignedOut(this.userId, this.id, now));
        return now;
    }

    /**
     * Ends this session because its browser signed in again: revoked like a sign-out, but
     * recording no `UserSignedOut`. An ended session is left as it is. Returns whether it
     * ended now, so the caller can skip the write.
     */
    replace(): boolean {
        const now = this.clock.now();
        if (this.statusAt(now) !== SessionStatus.Active) return false;
        this.revokedAtMs = now.getTime();
        return true;
    }

    /** The events recorded since the last pull. */
    pullEvents(): IdentityEvent[] {
        const out = this.events;
        this.events = [];
        return out;
    }

    private get absoluteExpiresAtMs(): number {
        return this.createdAtMs + ABSOLUTE_LIFETIME_MS;
    }

    private get idleExpiresAtMs(): number {
        return Math.min(this.lastSeenAtMs + IDLE_TIMEOUT_MS, this.absoluteExpiresAtMs);
    }

    private statusAt(now: Date): SessionStatus {
        if (this.revokedAtMs !== null) return SessionStatus.Revoked;
        return now.getTime() < this.idleExpiresAtMs ? SessionStatus.Active : SessionStatus.Expired;
    }

    // The current time, or `SessionRefused` with the end state when the session has ended.
    private activeNow(): Date {
        const now = this.clock.now();
        const status = this.statusAt(now);
        if (status !== SessionStatus.Active) {
            throw new SessionRefused(status);
        }
        return now;
    }
}
