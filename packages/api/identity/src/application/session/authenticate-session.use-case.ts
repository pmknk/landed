import { SessionExpired } from '../../domain/identity.errors';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import { UserStatus } from '../../domain/user/user.aggregate';
import { refuseEndedSession } from './ended-session';

export interface AuthenticateSessionCommand {
    /** The session token the browser presents. */
    readonly token: string;
}

export interface AuthenticatedSession {
    readonly userId: string;
    readonly sessionId: string;
}

/**
 * Checks the session a browser presents, in one read: an unknown, revoked or
 * expired session, or one whose user is disabled, is refused with `SessionExpired`. A use
 * of an active session is recorded, written at most once a minute and without a new version.
 */
export class AuthenticateSession {
    constructor(private readonly deps: { sessions: SessionRepository; tokens: SessionTokens }) {}

    async execute(input: AuthenticateSessionCommand): Promise<AuthenticatedSession> {
        const found = await this.deps.sessions.findWithUserStatusByTokenHash(
            this.deps.tokens.hash(input.token),
        );
        if (found === null || found.userStatus === UserStatus.Disabled) throw new SessionExpired();
        const { session } = found;

        const lastSeenMoved = refuseEndedSession(() => session.use());

        if (lastSeenMoved) await this.deps.sessions.recordLastSeen(session);
        return { userId: session.userId, sessionId: session.id };
    }
}
