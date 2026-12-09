// What the sign-in form makes of a failed `POST /api/auth/sign-in` (TRD API & contracts): a
// banner for a refusal or for a Landed it cannot reach, or the fields a 400 or 422 names.
// Anything it does not expect is "we couldn't reach Landed", so a person is never left without
// an answer.
import { AuthErrorCode } from '@landed/contracts';
import { ApiError, ApiErrorKind, type FieldIssue } from '@landed/web-shell';
import { authErrorCode } from '../../../shared/api/auth-error-code';
import { isSignInField } from './sign-in.form';

/** What went wrong with a sign-in, as the form tells the person. */
export const SignInFailureKind = {
    InvalidCredentials: 'invalid-credentials',
    Throttled: 'throttled',
    InvalidFields: 'invalid-fields',
    Unreachable: 'unreachable',
} as const;
export type SignInFailureKind = (typeof SignInFailureKind)[keyof typeof SignInFailureKind];

export type SignInFailure =
    | { readonly kind: typeof SignInFailureKind.InvalidCredentials; readonly clearsPassword: true }
    | {
          readonly kind: typeof SignInFailureKind.Throttled;
          readonly waitMinutes: number;
          readonly clearsPassword: true;
      }
    | {
          readonly kind: typeof SignInFailureKind.InvalidFields;
          readonly issues: readonly FieldIssue[];
          readonly clearsPassword: false;
      }
    | { readonly kind: typeof SignInFailureKind.Unreachable; readonly clearsPassword: false };

/** A failure the form shows as its banner: all but the fields a 400 or 422 names. */
export type SignInRefusal = Exclude<
    SignInFailure,
    { readonly kind: typeof SignInFailureKind.InvalidFields }
>;

const UNREACHABLE: SignInFailure = { kind: SignInFailureKind.Unreachable, clearsPassword: false };

/** `Retry-After` in whole minutes, rounded up and at least one; one without it (R13). */
function waitMinutes(retryAfterSeconds = 0): number {
    return Math.max(1, Math.ceil(retryAfterSeconds / 60));
}

/** The failure the form shows for an error the sign-in request threw. */
export function signInFailure(error: unknown): SignInFailure {
    if (!(error instanceof ApiError) || error.kind !== ApiErrorKind.Http) return UNREACHABLE;
    const { status, fieldIssues, retryAfterSeconds } = error;
    const code = authErrorCode(error);
    if (status === 401 && code === AuthErrorCode.enum.InvalidCredentials) {
        return { kind: SignInFailureKind.InvalidCredentials, clearsPassword: true };
    }
    if (status === 429) {
        return {
            kind: SignInFailureKind.Throttled,
            waitMinutes: waitMinutes(retryAfterSeconds),
            clearsPassword: true,
        };
    }
    if (status === 400 || status === 422) {
        // Only an issue on a field the form shows can be shown; one that names none (an
        // empty path, a key the form lacks) gets the banner, or the person would see nothing.
        const issues = fieldIssues.filter(({ path: [field] }) => isSignInField(field));
        if (issues.length > 0) {
            return { kind: SignInFailureKind.InvalidFields, issues, clearsPassword: false };
        }
    }
    return UNREACHABLE;
}
