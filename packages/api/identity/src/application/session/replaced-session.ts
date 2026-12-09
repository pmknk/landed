import { ConcurrencyError } from '../../domain/identity.errors';
import type { SessionRepository } from '../../domain/ports/session.repository';
import type { SessionTokens } from '../../domain/ports/session-tokens';
import { SessionStatus, type Session } from '../../domain/session/session.aggregate';

/** The browser's earlier session, ended by a new sign-in or sign-up, with its token hash. */
export interface ReplacedSession {
    readonly session: Session;
    readonly tokenHash: string;
}

/**
 * The browser's earlier session, ended, when it was still active, with its token hash;
 * null for any other token. The caller saves it with the new session (`saveReplaced`).
 */
export async function presentedSessionToReplace(
    deps: { sessions: SessionRepository; tokens: SessionTokens },
    presentedToken: string | undefined,
): Promise<ReplacedSession | null> {
    if (presentedToken === undefined) return null;
    const tokenHash = deps.tokens.hash(presentedToken);
    const earlier = await deps.sessions.findByTokenHash(tokenHash);
    return earlier?.replace() ? { session: earlier, tokenHash } : null;
}

/**
 * Saves the ended earlier session; ignores one that another request (a sign-in or sign-out
 * at the same time) ended first, so that race never fails this sign-in.
 */
export async function saveReplaced(
    sessions: SessionRepository,
    earlier: ReplacedSession,
): Promise<void> {
    try {
        await sessions.save(earlier.session);
    } catch (error) {
        if (!(error instanceof ConcurrencyError)) throw error;
        const now = await sessions.findByTokenHash(earlier.tokenHash);
        if (now?.status === SessionStatus.Active) throw error;
    }
}
