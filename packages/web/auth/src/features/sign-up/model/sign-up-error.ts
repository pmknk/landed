// What the sign-up form makes of a failed `POST /api/auth/sign-up`: an address that already
// has an account is shown on the email field, the fields a 400 or 422 names on their fields,
// closed sign-up and a Landed it cannot reach as a banner. Anything it does not expect is
// "we couldn't reach Landed", so a person is never left without an answer.
import { AuthErrorCode } from '@landed/contracts';
import { ApiError, ApiErrorKind, type FieldIssue } from '@landed/web-shell';
import { authErrorCode } from '../../../shared/api/auth-error-code';
import { isSignUpField } from './sign-up.form';

/** What went wrong with a sign-up, as the form tells the person. */
export const SignUpFailureKind = {
    EmailTaken: 'email-taken',
    Closed: 'closed',
    InvalidFields: 'invalid-fields',
    Unreachable: 'unreachable',
} as const;
export type SignUpFailureKind = (typeof SignUpFailureKind)[keyof typeof SignUpFailureKind];

export type SignUpFailure =
    | { readonly kind: typeof SignUpFailureKind.EmailTaken }
    | { readonly kind: typeof SignUpFailureKind.Closed }
    | {
          readonly kind: typeof SignUpFailureKind.InvalidFields;
          readonly issues: readonly FieldIssue[];
      }
    | { readonly kind: typeof SignUpFailureKind.Unreachable };

/** A failure the form shows as its banner: closed sign-up, or no answer it understands. */
export type SignUpRefusal = Extract<
    SignUpFailure,
    { readonly kind: typeof SignUpFailureKind.Closed | typeof SignUpFailureKind.Unreachable }
>;

const UNREACHABLE: SignUpFailure = { kind: SignUpFailureKind.Unreachable };

/** The failure the form shows for an error the sign-up request threw. */
export function signUpFailure(error: unknown): SignUpFailure {
    if (!(error instanceof ApiError) || error.kind !== ApiErrorKind.Http) return UNREACHABLE;
    const { status, fieldIssues } = error;
    const code = authErrorCode(error);
    if (status === 409 && code === AuthErrorCode.enum.EmailTaken) {
        return { kind: SignUpFailureKind.EmailTaken };
    }
    if (status === 403 && code === AuthErrorCode.enum.SignUpClosed) {
        return { kind: SignUpFailureKind.Closed };
    }
    if (status === 400 || status === 422) {
        // Only an issue on a field the form shows can be shown; one that names none gets the
        // banner, or the person would see nothing.
        const issues = fieldIssues.filter(({ path: [field] }) => isSignUpField(field));
        if (issues.length > 0) return { kind: SignUpFailureKind.InvalidFields, issues };
    }
    return UNREACHABLE;
}
