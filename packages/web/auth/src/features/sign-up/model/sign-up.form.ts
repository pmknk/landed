// The sign-up form's state: validated with the shared schema the API validates with
// (react-conventions §5), its refusals shown as `auth` messages (ADR 0007).
import { zodResolver } from '@hookform/resolvers/zod';
import { MIN_NEW_PASSWORD_LENGTH, SignUpInput } from '@landed/contracts';
import { issueMessage, type SchemaIssue } from '@landed/web-shell';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';

/** What the person types; the schema trims the name and email and lower-cases the email. */
export type SignUpFormValues = z.input<typeof SignUpInput>;

export type SignUpField = keyof SignUpFormValues;

/**
 * Sign-up's messages live under `auth:errors.signUp.<field>.<code>`, apart from sign-in's:
 * a short password means something else here than an empty one there.
 */
const SIGN_UP_ERRORS = 'signUp';

/** Whether an issue path's first part names one of the form's fields. */
export function isSignUpField(name: PropertyKey | undefined): name is SignUpField {
    return typeof name === 'string' && Object.hasOwn(SignUpInput.shape, name);
}

/** The message at `auth:errors.signUp.<field>.<code>` in the current language. */
export function signUpIssueMessage({ path, code }: SchemaIssue): string {
    return issueMessage(
        AUTH_NAMESPACE,
        { path: [SIGN_UP_ERRORS, ...path], code },
        { min: MIN_NEW_PASSWORD_LENGTH },
    );
}

/** Every field starts empty; a failed check focuses the first invalid field. */
export function useSignUpForm() {
    return useForm<SignUpFormValues, unknown, SignUpInput>({
        resolver: zodResolver(SignUpInput),
        defaultValues: { name: '', email: '', password: '' },
        shouldFocusError: true,
    });
}
