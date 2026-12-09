import type { EventBus } from '@landed/kernel';
import { ConcurrencyError, SessionExpired } from '../../domain/identity.errors';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import { SessionStatus } from '../../domain/session/session.aggregate';
import { refuseEndedSession } from '../session/ended-session';

export interface SignOutCommand {
    /** The token of the session to end. */
    readonly token: string;
}

/**
 * Ends the session with this token, and only that one, recording one `UserSignedOut`. A
 * session already signed out, e.g. by a sign-out sent at the same time, stays signed out and
 * records nothing more. An unknown or expired session is refused with `SessionExpired` and
 * records nothing.
 */
export class SignOut {
    constructor(
        private readonly deps: {
            sessions: SessionRepository;
            tokens: SessionTokens;
            events: EventBus;
        },
    ) {}

    async execute(input: SignOutCommand): Promise<void> {
        const tokenHash = this.deps.tokens.hash(input.token);
        const session = await this.deps.sessions.findByTokenHash(tokenHash);
        if (session === null) throw new SessionExpired();
        if (session.status === SessionStatus.Revoked) return;

        refuseEndedSession(() => session.revoke());

        try {
            await this.deps.sessions.save(session);
        } catch (error) {
            // Another request saved it first; if that signed it out, there is nothing left to do.
            if (!(error instanceof ConcurrencyError)) throw error;
            const now = await this.deps.sessions.findByTokenHash(tokenHash);
            if (now?.status !== SessionStatus.Revoked) throw error;
            return;
        }
        await this.deps.events.publishAll(session.pullEvents());
    }
}
