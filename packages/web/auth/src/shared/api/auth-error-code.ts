// The code of a refused auth request, typed with `AuthErrorCode` from `@landed/contracts`: a
// comparison with a misspelt or renamed code fails to compile instead of a refusal reaching
// the person as "we couldn't reach Landed".
import { AuthErrorCode } from '@landed/contracts';
import type { ApiError } from '@landed/web-shell';

/**
 * The `AuthErrorCode` in the answer's body; undefined for an answer without one, or with a
 * generic code outside it (`Forbidden`, `Conflict`), which the web shows its generic error for.
 */
export function authErrorCode(error: ApiError): AuthErrorCode | undefined {
    const parsed = AuthErrorCode.safeParse(error.code);
    return parsed.success ? parsed.data : undefined;
}
