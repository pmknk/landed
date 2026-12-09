import { Alert, AlertDescription, AlertTitle } from '@landed/design-system';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { SignInFailureKind, type SignInRefusal } from '../model/sign-in-error';

/** Each banner's messages: `<key>.title` and `<key>.text` in the `auth` namespace. */
const MESSAGES: Record<SignInRefusal['kind'], string> = {
    [SignInFailureKind.InvalidCredentials]: 'signIn.refused.credentials',
    [SignInFailureKind.Throttled]: 'signIn.refused.throttled',
    [SignInFailureKind.Unreachable]: 'signIn.refused.unreachable',
};

export interface SignInRefusalBannerProps {
    readonly refusal: SignInRefusal;
    /** The form focuses the banner after every refusal (TRD Q16). */
    readonly ref?: Ref<HTMLDivElement>;
}

/**
 * Why the sign-in did not go through, as one `err` banner with a title and a text (R3, R13).
 * It has no live-region role: it is focusable (`tabIndex={-1}`) and the form focuses it.
 */
export function SignInRefusalBanner({ refusal, ref }: SignInRefusalBannerProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const messages = MESSAGES[refusal.kind];
    return (
        <Alert ref={ref} variant="err" tabIndex={-1} className="border-err-line [&>svg]:size-4">
            <AlertTitle>{t(`${messages}.title`)}</AlertTitle>
            <AlertDescription className="text-body text-err-text">
                {refusal.kind === SignInFailureKind.Throttled
                    ? t(`${messages}.text`, { count: refusal.waitMinutes })
                    : t(`${messages}.text`)}
            </AlertDescription>
        </Alert>
    );
}
