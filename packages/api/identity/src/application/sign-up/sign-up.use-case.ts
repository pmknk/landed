import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import { SignUpClosed } from '../../domain/identity.errors';
import type { IdentityTransaction } from '../../domain/ports/identity-transaction';
import type { PasswordHasher } from '../../domain/ports/password-hasher';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import { Session } from '../../domain/session/session.aggregate';
import { EmailAddress } from '../../domain/user/email-address';
import { User } from '../../domain/user/user.aggregate';
import { presentedSessionToReplace, saveReplaced } from '../session/replaced-session';

export interface SignUpCommand {
    readonly name: string;
    readonly email: string;
    readonly password: string;
    /** The session token the browser already holds, if any; that session ends on success. */
    readonly presentedToken?: string;
}

export interface SignUpResult {
    /** The new session's token, handed to the browser once and never stored. */
    readonly token: string;
    readonly sessionId: string;
    readonly userId: string;
    /** The session's absolute expiry. */
    readonly expiresAt: Date;
}

/**
 * Creates an account with a password and signs it in at once. Refused with `SignUpClosed`
 * when the deployment allows no new accounts, and with `EmailAlreadyInUse` when another user
 * has the email. The password is hashed before the email is checked, so a taken email takes
 * as long as a free one. The user, its first session and the browser's earlier session it
 * ends are stored in one transaction.
 */
export class SignUp {
    constructor(
        private readonly deps: {
            sessions: SessionRepository;
            hasher: PasswordHasher;
            tokens: SessionTokens;
            clock: Clock;
            ids: IdGenerator;
            events: EventBus;
            transaction: IdentityTransaction;
            /** Whether the deployment allows creating an account (`LANDED_SIGNUP`). */
            signUpOpen: boolean;
        },
    ) {}

    async execute(input: SignUpCommand): Promise<SignUpResult> {
        if (!this.deps.signUpOpen) throw new SignUpClosed();
        const email = EmailAddress.parse(input.email);
        const passwordHash = await this.deps.hasher.hash(input.password);
        const user = User.create({
            id: this.deps.ids.next(),
            email,
            name: input.name,
            passwordHash,
            clock: this.deps.clock,
        });

        const earlier = await presentedSessionToReplace(this.deps, input.presentedToken);
        const { session, token } = Session.start({
            id: this.deps.ids.next(),
            userId: user.id,
            tokens: this.deps.tokens,
            clock: this.deps.clock,
        });
        await this.deps.transaction.run(async ({ users, sessions }) => {
            await users.add(user);
            if (earlier !== null) await saveReplaced(sessions, earlier);
            await sessions.add(session);
        });
        await this.deps.events.publishAll([...user.pullEvents(), ...session.pullEvents()]);

        return {
            token,
            sessionId: session.id,
            userId: user.id,
            expiresAt: session.absoluteExpiresAt,
        };
    }
}
