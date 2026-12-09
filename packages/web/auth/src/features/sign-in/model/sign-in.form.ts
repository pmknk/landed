// The sign-in form's state: validated with the shared schema the API validates with
// (react-conventions §5), its refusals shown as `auth` messages (ADR 0007).
import { zodResolver } from '@hookform/resolvers/zod';
import { SignInWithPasswordInput } from '@landed/contracts';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { issueMessage, type SchemaIssue } from '@landed/web-shell';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';

/** What the person types; the schema trims and lower-cases the email before it is sent. */
export type SignInFormValues = z.input<typeof SignInWithPasswordInput>;

export type SignInField = keyof SignInFormValues;

/** Whether an issue path's first part names one of the form's fields. */
export function isSignInField(name: PropertyKey | undefined): name is SignInField {
    return typeof name === 'string' && Object.hasOwn(SignInWithPasswordInput.shape, name);
}

/** The message at `auth:errors.<field>.<code>` in the current language. */
export function signInIssueMessage(issue: SchemaIssue): string {
    return issueMessage(AUTH_NAMESPACE, issue);
}

/** Both fields start empty; a failed check focuses the first invalid field. */
export function useSignInForm() {
    return useForm<SignInFormValues, unknown, SignInWithPasswordInput>({
        resolver: zodResolver(SignInWithPasswordInput),
        defaultValues: { email: '', password: '' },
        shouldFocusError: true,
    });
}
