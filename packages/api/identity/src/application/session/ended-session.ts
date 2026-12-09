import { SessionExpired, SessionRefused } from '../../domain/identity.errors';

/**
 * Runs a change on a session (`use`, `revoke`), answering an ended session the way every
 * session check answers it: `SessionExpired`, one code for every way a session ends.
 */
export function refuseEndedSession<T>(change: () => T): T {
    try {
        return change();
    } catch (error) {
        if (error instanceof SessionRefused) throw new SessionExpired();
        throw error;
    }
}
