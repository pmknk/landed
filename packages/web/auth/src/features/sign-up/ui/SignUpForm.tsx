import { Link } from '@tanstack/react-router';
import { AuthErrorCode, MIN_NEW_PASSWORD_LENGTH } from '@landed/contracts';
import { Button, Field, Input, PasswordInput } from '@landed/design-system';
import type { FieldIssue } from '@landed/web-shell';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthPath } from '../../../shared/config/auth-path';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { useSignUp } from '../api/sign-up.mutation';
import { signUpFailure, SignUpFailureKind, type SignUpRefusal } from '../model/sign-up-error';
import {
    isSignUpField,
    signUpIssueMessage,
    useSignUpForm,
    type SignUpField,
} from '../model/sign-up.form';
import { SignUpRefusalBanner } from './SignUpRefusalBanner';

/** The type the email field is marked with when its address already has an account. */
const EMAIL_TAKEN = AuthErrorCode.enum.EmailTaken;

export interface SignUpFormProps {
    /** Called once the API has created the account and signed it in (204). */
    readonly onSignedUp: () => void;
    /** Told when the banner appears or goes, so the page can put "Error: " in its title. */
    readonly onRefusalChange?: (refused: boolean) => void;
}

/**
 * Create an account with a name, a work email and a password, in the sign-in form's large
 * fields. Every field is checked with the shared `SignUpInput` before anything is sent; the
 * password's hint names its shortest length. Missing or malformed details, and the fields a
 * 400 or 422 names, are shown on their fields with focus on the first. An address that already
 * has an account is shown on the email field, with a way to sign in instead. Closed sign-up or
 * a Landed that cannot be reached shows one banner, which takes focus on every attempt; all
 * fields keep what was typed.
 */
export function SignUpForm({ onSignedUp, onRefusalChange }: SignUpFormProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const form = useSignUpForm();
    const signUp = useSignUp();
    const [refusal, setRefusal] = useState<SignUpRefusal | null>(null);
    const bannerRef = useRef<HTMLDivElement>(null);
    const { errors } = form.formState;

    // Every refusal is a new object, so focus moves to the banner even when it says the same
    // thing as last time: the banner has no live-region role, focus makes it read.
    useEffect(() => {
        if (refusal) bannerRef.current?.focus();
    }, [refusal]);

    function showRefusal(next: SignUpRefusal | null): void {
        setRefusal(next);
        onRefusalChange?.(next !== null);
    }

    function clearRefusal(): void {
        if (refusal) showRefusal(null);
    }

    /** Marks the fields a 400 or 422 names, as the client-side check does, and focuses the first. */
    function markFields(issues: readonly FieldIssue[]): void {
        const marks = issues.flatMap(({ path: [field], code }) =>
            isSignUpField(field) ? [{ field, code }] : [],
        );
        marks.forEach(({ field, code }, index) => {
            form.setError(field, { type: code }, { shouldFocus: index === 0 });
        });
    }

    /** Runs only when every field passes the shared schema; otherwise marks them. */
    const sendIfValid = form.handleSubmit(async (values) => {
        try {
            await signUp.mutateAsync(values);
        } catch (error) {
            const failure = signUpFailure(error);
            if (failure.kind === SignUpFailureKind.EmailTaken) {
                form.setError('email', { type: EMAIL_TAKEN }, { shouldFocus: true });
            } else if (failure.kind === SignUpFailureKind.InvalidFields) {
                markFields(failure.issues);
            } else {
                showRefusal({ ...failure });
            }
            return;
        }
        onSignedUp();
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        clearRefusal();
        void sendIfValid(event);
    }

    /** The field's error in the current language, from the issue code it was marked with. */
    function errorOf(field: SignUpField): ReactNode {
        const code = errors[field]?.type;
        if (!code) return undefined;
        if (field === 'email' && code === EMAIL_TAKEN) {
            return (
                <>
                    {t('signUp.emailTaken')}{' '}
                    <Link to={AuthPath.SignIn} className="text-small">
                        {t('signUp.signInInstead')}
                    </Link>
                </>
            );
        }
        return signUpIssueMessage({ path: [field], code: String(code) });
    }

    return (
        <form
            noValidate
            onSubmit={submit}
            aria-label={t('signUp.formLabel')}
            className="flex flex-col gap-[1.125rem]"
        >
            {refusal && <SignUpRefusalBanner ref={bannerRef} refusal={refusal} />}
            <Field label={t('signUp.name')} error={errorOf('name')}>
                <Input
                    type="text"
                    autoComplete="name"
                    inputSize="lg"
                    placeholder={t('signUp.namePlaceholder')}
                    {...form.register('name', { onChange: clearRefusal })}
                />
            </Field>
            <Field label={t('signUp.email')} error={errorOf('email')}>
                <Input
                    type="email"
                    autoComplete="email"
                    inputSize="lg"
                    placeholder={t('signUp.emailPlaceholder')}
                    {...form.register('email', { onChange: clearRefusal })}
                />
            </Field>
            <Field
                label={t('signUp.password')}
                description={t('signUp.passwordHint', { min: MIN_NEW_PASSWORD_LENGTH })}
                error={errorOf('password')}
            >
                <PasswordInput
                    autoComplete="new-password"
                    inputSize="lg"
                    placeholder={t('signUp.passwordPlaceholder')}
                    toggleLabel={t('signUp.showPassword')}
                    {...form.register('password', { onChange: clearRefusal })}
                />
            </Field>
            <Button
                type="submit"
                size="lg"
                loading={signUp.isPending}
                loadingLabel=""
                className="relative overflow-hidden font-medium"
            >
                {signUp.isPending ? (
                    <>
                        {t('signUp.pending')}
                        <span
                            aria-hidden="true"
                            className="m-indet absolute inset-x-0 bottom-0 h-0.5"
                        />
                    </>
                ) : (
                    <>
                        {t('signUp.submit')}
                        <span aria-hidden="true" className="arr">
                            →
                        </span>
                    </>
                )}
            </Button>
        </form>
    );
}
