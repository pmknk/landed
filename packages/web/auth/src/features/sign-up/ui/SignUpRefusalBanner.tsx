import { Alert, AlertDescription, AlertTitle } from '@landed/design-system';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { SignUpFailureKind, type SignUpRefusal } from '../model/sign-up-error';

/** Each banner's messages: `<key>.title` and `<key>.text` in the `auth` namespace. */
const MESSAGES: Record<SignUpRefusal['kind'], string> = {
    [SignUpFailureKind.Closed]: 'signUp.refused.closed',
    [SignUpFailureKind.Unreachable]: 'signUp.refused.unreachable',
};

export interface SignUpRefusalBannerProps {
    readonly refusal: SignUpRefusal;
    /** The form focuses the banner after every refusal. */
    readonly ref?: Ref<HTMLDivElement>;
}

/**
 * Why the account was not created, as one `err` banner with a title and a text, drawn as the
 * sign-in form's. It has no live-region role: it is focusable (`tabIndex={-1}`) and the form
 * focuses it.
 */
export function SignUpRefusalBanner({ refusal, ref }: SignUpRefusalBannerProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const messages = MESSAGES[refusal.kind];
    return (
        <Alert ref={ref} variant="err" tabIndex={-1} className="border-err-line [&>svg]:size-4">
            <AlertTitle>{t(`${messages}.title`)}</AlertTitle>
            <AlertDescription className="text-body text-err-text">
                {t(`${messages}.text`)}
            </AlertDescription>
        </Alert>
    );
}
