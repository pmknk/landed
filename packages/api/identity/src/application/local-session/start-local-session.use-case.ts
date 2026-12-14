import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import { AccountDisabled, InvalidCredentials } from '../../domain/identity.errors';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import type { UserRepository } from '../../domain/ports/user.repository';
import { Session } from '../../domain/session/session.aggregate';
import { EmailAddress } from '../../domain/user/email-address';
import { UserStatus } from '../../domain/user/user.aggregate';

export interface StartLocalSessionCommand {
    /** The email of the local Owner, as Landed Desktop created the account. */
    readonly email: string;
}

export interface StartLocalSessionResult {
    /** The new session's token, handed to the desktop app once and never stored. */
    readonly token: string;
    readonly userId: string;
    /** The session's absolute expiry. */
    readonly expiresAt: Date;
}

/**
 * Starts a session for a user without a password, for Landed Desktop only: the caller has
 * already proved it is the desktop app on this computer (loopback and the per-launch secret,
 * checked by the API's desktop module, which exists only when the app started the API). An
 * unknown email is refused like a wrong password; a disabled account is refused.
 */
export class StartLocalSession {
    constructor(
        private readonly deps: {
            users: UserRepository;
            sessions: SessionRepository;
            tokens: SessionTokens;
            clock: Clock;
            ids: IdGenerator;
            events: EventBus;
        },
    ) {}

    async execute(input: StartLocalSessionCommand): Promise<StartLocalSessionResult> {
        const user = await this.deps.users.findByEmail(EmailAddress.parse(input.email));
        if (user === null) throw new InvalidCredentials();
        if (user.status === UserStatus.Disabled) throw new AccountDisabled();
        const { session, token } = Session.start({
            id: this.deps.ids.next(),
            userId: user.id,
            tokens: this.deps.tokens,
            clock: this.deps.clock,
        });
        await this.deps.sessions.add(session);
        await this.deps.events.publishAll(session.pullEvents());
        return { token, userId: user.id, expiresAt: session.absoluteExpiresAt };
    }
}
