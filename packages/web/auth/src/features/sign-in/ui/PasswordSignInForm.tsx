import { Button, Field, Input, PasswordInput } from '@landed/design-system';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import type { FieldIssue } from '@landed/web-shell';
import { useSignInWithPassword } from '../api/sign-in.mutation';
import {
    isSignInField,
    signInIssueMessage,
    useSignInForm,
    type SignInField,
} from '../model/sign-in.form';
import {
    signInFailure,
    SignInFailureKind,
    type SignInFailure,
    type SignInRefusal,
} from '../model/sign-in-error';
import { SignInRefusalBanner } from './SignInRefusalBanner';

export interface PasswordSignInFormProps {
    /** Called once the API has signed the person in (204); where they land is not the form's. */
    readonly onSignedIn: () => void;
    /** Told when the banner appears or goes, so the page can put "Error: " in its title (R4). */
    readonly onRefusalChange?: (refused: boolean) => void;
}

/**
 * Sign in with a work email and a password (R2–R6, R13), in large fields with placeholders.
 * Missing or malformed details, and the fields a 400 or 422 names, are shown on their fields
 * with focus on the first. A refusal or a Landed that cannot be reached shows one banner,
 * which takes focus on every attempt. A refusal keeps the email and clears the password; an
 * unreachable Landed keeps both.
 */
export function PasswordSignInForm({ onSignedIn, onRefusalChange }: PasswordSignInFormProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const form = useSignInForm();
    const signIn = useSignInWithPassword();
    const [refusal, setRefusal] = useState<SignInRefusal | null>(null);
    const bannerRef = useRef<HTMLDivElement>(null);
    const { errors } = form.formState;

    // Every refusal is a new object, so focus moves to the banner even when it says the same
    // thing as last time (TRD Q16): the banner has no live-region role, focus makes it read.
    useEffect(() => {
        if (refusal) bannerRef.current?.focus();
    }, [refusal]);

    function showRefusal(next: SignInRefusal | null): void {
        setRefusal(next);
        onRefusalChange?.(next !== null);
    }

    function clearRefusal(): void {
        if (refusal) showRefusal(null);
    }

    /** Marks the fields a 400 or 422 names, as the client-side check does, and focuses the first. */
    function markFields(issues: readonly FieldIssue[]): void {
        const marks = issues.flatMap(({ path: [field], code }) =>
            isSignInField(field) ? [{ field, code }] : [],
        );
        marks.forEach(({ field, code }, index) => {
            form.setError(field, { type: code }, { shouldFocus: index === 0 });
        });
    }

    function showFailure(failure: SignInFailure): void {
        if (failure.kind === SignInFailureKind.InvalidFields) {
            markFields(failure.issues);
            return;
        }
        if (failure.clearsPassword) form.setValue('password', '');
        showRefusal({ ...failure });
    }

    /** Runs only when both fields pass the shared schema; otherwise marks them. */
    const sendIfValid = form.handleSubmit(async (values) => {
        try {
            await signIn.mutateAsync(values);
        } catch (error) {
            showFailure(signInFailure(error));
            return;
        }
        onSignedIn();
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        clearRefusal();
        void sendIfValid(event);
    }

    /** The field's error in the current language, from the issue code it was marked with. */
    function errorOf(field: SignInField): string | undefined {
        const code = errors[field]?.type;
        return code ? signInIssueMessage({ path: [field], code: String(code) }) : undefined;
    }

    return (
        <form
            noValidate
            onSubmit={submit}
            aria-label={t('signIn.formLabel')}
            className="flex flex-col gap-[1.125rem]"
        >
            {refusal && <SignInRefusalBanner ref={bannerRef} refusal={refusal} />}
            <Field label={t('signIn.email')} error={errorOf('email')}>
                <Input
                    type="email"
                    autoComplete="username"
                    inputSize="lg"
                    placeholder={t('signIn.emailPlaceholder')}
                    {...form.register('email', { onChange: clearRefusal })}
                />
            </Field>
            <Field label={t('signIn.password')} error={errorOf('password')}>
                <PasswordInput
                    autoComplete="current-password"
                    inputSize="lg"
                    placeholder={t('signIn.passwordPlaceholder')}
                    toggleLabel={t('signIn.showPassword')}
                    {...form.register('password', { onChange: clearRefusal })}
                />
            </Field>
            <Button
                type="submit"
                size="lg"
                loading={signIn.isPending}
                loadingLabel=""
                className="relative overflow-hidden font-medium"
            >
                {signIn.isPending ? (
                    <>
                        {t('signIn.pending')}
                        <span
                            aria-hidden="true"
                            className="m-indet absolute inset-x-0 bottom-0 h-0.5"
                        />
                    </>
                ) : (
                    <>
                        {t('signIn.submit')}
                        <span aria-hidden="true" className="arr">
                            →
                        </span>
                    </>
                )}
            </Button>
        </form>
    );
}
