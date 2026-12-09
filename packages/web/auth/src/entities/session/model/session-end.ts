// How a failed request says the session is gone (R8, R21): a 401 `SessionExpired` means the
// session ended while in use, a 401 without a code means the browser holds none.
import { AuthErrorCode } from '@landed/contracts';
import { ApiError, ApiErrorKind } from '@landed/web-shell';
import { authErrorCode } from '../../../shared/api/auth-error-code';

/** The status of an answer that found no session to act for. */
const UNAUTHORIZED = 401;

/** `Expired`: the session ended (401 `SessionExpired`); `Absent`: none was sent (401, no code). */
export const SessionEnd = { Expired: 'expired', Absent: 'absent' } as const;
export type SessionEnd = (typeof SessionEnd)[keyof typeof SessionEnd];

/** How the session ended, when `error` says it did; `undefined` for any other failure. */
export function sessionEndOf(error: unknown): SessionEnd | undefined {
    if (
        !(error instanceof ApiError) ||
        error.kind !== ApiErrorKind.Http ||
        error.status !== UNAUTHORIZED
    ) {
        return undefined;
    }
    if (authErrorCode(error) === AuthErrorCode.enum.SessionExpired) return SessionEnd.Expired;
    // No code at all, not merely no AuthErrorCode: the browser sent no session.
    if (error.code === undefined) return SessionEnd.Absent;
    return undefined;
}
