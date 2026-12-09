// The search of `/sign-in` (R9, R21): where to go once signed in, and why the person was sent
// here. Parsing never fails: an unsafe `returnTo` or an unknown `error` is dropped silently,
// so a crafted link can only lead to the sign-in page itself.
import { AuthErrorCode, SafeReturnPath } from '@landed/contracts';
import { z } from 'zod';
import { SignInSearchParam } from '../../../shared/config/sign-in-search-param';

export const SignInSearch = z.object({
    /** A path on our own origin, with its search; anything else is `undefined`. */
    [SignInSearchParam.ReturnTo]: SafeReturnPath.optional(),
    /**
     * `SessionExpired` shows the session-ended notice; any other value is dropped. Taken from
     * `AuthErrorCode`, so renaming the code there fails to compile here.
     */
    [SignInSearchParam.Error]: AuthErrorCode.extract([AuthErrorCode.enum.SessionExpired])
        .optional()
        .catch(undefined),
});
export type SignInSearch = z.infer<typeof SignInSearch>;
