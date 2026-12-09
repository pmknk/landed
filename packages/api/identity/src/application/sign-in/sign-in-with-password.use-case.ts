import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import { EmailAddress } from '../../domain/user/email-address';
import {
    AccountDisabled,
    ConcurrencyError,
    InvalidCredentials,
    SignInThrottled,
    SignInUnavailable,
} from '../../domain/identity.errors';
import { SignInFailed, SignInFailureReason } from '../../domain/identity.events';
import type { IdentityTransaction } from '../../domain/ports/identity-transaction';
import type { PasswordHasher } from '../../domain/ports/password-hasher';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import type { SignInThrottle, SignInThrottleKey } from '../../domain/ports/sign-in-throttle';
import { hashEmail } from '../../domain/sign-in/email-hash';
import type { UserRepository } from '../../domain/ports/user.repository';
import { Session } from '../../domain/session/session.aggregate';
import { UserStatus, type User } from '../../domain/user/user.aggregate';
import { presentedSessionToReplace, saveReplaced } from '../session/replaced-session';

/** The error each refusal is thrown as; its name is the reason `SignInFailed` records. */
const REFUSAL_ERRORS = { InvalidCredentials, AccountDisabled } as const satisfies Record<
    SignInFailureReason,
    new () => Error
>;

export interface SignInWithPasswordCommand {
    readonly email: string;
    readonly password: string;
    /** The session token the browser already holds, if any; that session ends on success. */
    readonly presentedToken?: string;
    /** The client's IP address, which the throttle counts failures per. */
    readonly ip: string;
}

export interface SignInWithPasswordResult {
    /** The new session's token, handed to the browser once and never stored. */
    readonly token: string;
    readonly sessionId: string;
    readonly userId: string;
    /** The session's absolute expiry. */
    readonly expiresAt: Date;
}

/**
 * Starts a password session for the user with this email and password. The throttle takes
 * the attempt first, counting it as a failure until it signs in, so parallel attempts cannot
 * pass the limit together; a held-back attempt looks up no user and hashes no password. Every
 * other attempt verifies exactly one password (a dummy one when there is no user or no usable
 * password hash), so the refusals take alike and do not tell whether the email belongs to a
 * user. A new session is stored in one transaction with the browser's earlier session it ends.
 */
export class SignInWithPassword {
    constructor(
        private readonly deps: {
            users: UserRepository;
            sessions: SessionRepository;
            hasher: PasswordHasher;
            tokens: SessionTokens;
            clock: Clock;
            ids: IdGenerator;
            events: EventBus;
            throttle: SignInThrottle;
            transaction: IdentityTransaction;
        },
    ) {}

    async execute(input: SignInWithPasswordCommand): Promise<SignInWithPasswordResult> {
        const email = EmailAddress.parse(input.email);
        const key: SignInThrottleKey = { emailHash: await hashEmail(email), ip: input.ip };
        await this.takeAttempt(key);

        // The attempt stays counted as a failure for every refusal below.
        const user = await this.deps.users.findByEmail(email);
        const passwordMatches = await this.verify(user, input.password);
        if (user === null || !passwordMatches) {
            return this.refuse(SignInFailureReason.InvalidCredentials, user);
        }
        if (user.status === UserStatus.Disabled) {
            return this.refuse(SignInFailureReason.AccountDisabled, user);
        }

        // Before the session starts, so a throttle that cannot be reached starts none.
        await this.failClosed((throttle) => throttle.succeeded(key));
        await this.rehashIfOutdated(user, input.password);
        const earlier = await presentedSessionToReplace(this.deps, input.presentedToken);
        const { session, token } = Session.start({
            id: this.deps.ids.next(),
            userId: user.id,
            tokens: this.deps.tokens,
            clock: this.deps.clock,
        });
        await this.deps.transaction.run(async ({ sessions }) => {
            if (earlier !== null) await saveReplaced(sessions, earlier);
            await sessions.add(session);
        });
        await this.deps.events.publishAll(session.pullEvents());

        return {
            token,
            sessionId: session.id,
            userId: user.id,
            expiresAt: session.absoluteExpiresAt,
        };
    }

    /**
     * Takes the attempt from the throttle; throws `SignInThrottled` while the email or the IP
     * address must still wait.
     */
    private async takeAttempt(key: SignInThrottleKey): Promise<void> {
        const wait = await this.failClosed((throttle) => throttle.attempt(key));
        if (wait !== null) throw new SignInThrottled(wait.waitSeconds);
    }

    /** Calls the throttle; when it cannot be reached, sign-in fails closed. */
    private async failClosed<T>(call: (throttle: SignInThrottle) => Promise<T>): Promise<T> {
        try {
            return await call(this.deps.throttle);
        } catch (cause) {
            throw new SignInUnavailable({ cause });
        }
    }

    private verify(user: User | null, password: string): Promise<boolean> {
        const stored = user?.passwordHash ?? null;
        return stored === null
            ? this.deps.hasher.verifyDummy(password)
            : this.deps.hasher.verify(password, stored);
    }

    private async refuse(reason: SignInFailureReason, user: User | null): Promise<never> {
        await this.deps.events.publishAll([
            new SignInFailed(reason, user?.id ?? null, this.deps.clock.now()),
        ]);
        throw new REFUSAL_ERRORS[reason]();
    }

    /**
     * Stores the password with the current parameters when its hash is outdated. When another
     * request changed the user first (e.g. a sign-in at the same time that rehashed it), the
     * rehash is left to a later sign-in: it never fails this one.
     */
    private async rehashIfOutdated(user: User, password: string): Promise<void> {
        if (!user.passwordHash?.needsRehash()) return;
        user.replacePasswordHash(await this.deps.hasher.hash(password));
        try {
            await this.deps.users.save(user);
        } catch (error) {
            if (!(error instanceof ConcurrencyError)) throw error;
        }
    }
}
