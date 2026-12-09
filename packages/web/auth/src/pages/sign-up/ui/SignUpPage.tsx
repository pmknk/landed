import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import {
    COMMON_NAMESPACE,
    MainLandmark,
    PageFooter,
    PageHeader,
    useDocumentTitle,
} from '@landed/web-shell';
import { Ban } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SignUpForm } from '../../../features/sign-up';
import { AuthPath } from '../../../shared/config/auth-path';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { PAGE_GUTTER, PAGE_HEADING } from '../../../shared/ui/page-gutter';
import { ProductAside } from '../../../widgets/product-aside';

export interface SignUpPageProps {
    /** Whether new accounts may be created (`AuthConfig.signup`); closed shows a notice. */
    readonly signupOpen: boolean;
}

/**
 * `/sign-up`, drawn as `/sign-in`: the header, `main` with the one `h1` and the form column,
 * and the footer, then the product aside: beside them while both fit (900 px), after them
 * below that. "Already have an account? Sign in" stands under the `h1`. Nothing is focused on
 * load; the title starts with "Error: " while the form shows a refusal. Once the account is
 * created the person is signed in: the cache of any earlier session is cleared and they go on
 * to name their workspace. While sign-up is closed the page says so instead of the form.
 */
export function SignUpPage({ signupOpen }: SignUpPageProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const queryClient = useQueryClient();
    const router = useRouter();
    const [refused, setRefused] = useState(false);
    const title = t(signupOpen ? 'signUp.title' : 'signUpClosed.title');
    useDocumentTitle(refused ? t('errorTitle', { ns: COMMON_NAMESPACE, title }) : title);

    function continueSignedUp(): void {
        queryClient.clear();
        void router.navigate({ href: AuthPath.AfterSignUp, replace: true });
    }

    return (
        <div className="flex min-h-dvh flex-wrap bg-surface min-[56.25rem]:h-dvh min-[56.25rem]:overflow-hidden">
            <div
                className={`flex min-w-0 flex-[999_1_32.5rem] flex-col gap-10 bg-background py-7 min-[56.25rem]:h-dvh min-[56.25rem]:overflow-y-auto ${PAGE_GUTTER}`}
            >
                <PageHeader />
                <MainLandmark className="m-page flex flex-1 items-center">
                    {signupOpen ? (
                        <div className="mx-auto flex w-full max-w-100 flex-col gap-7">
                            <div className="flex flex-col gap-1.5">
                                <h1 className={PAGE_HEADING}>{t('signUp.heading')}</h1>
                                <p className="text-muted-foreground">
                                    {t('signUp.haveAccount')}{' '}
                                    <Link to={AuthPath.SignIn}>{t('signUp.signIn')}</Link>
                                </p>
                            </div>
                            <SignUpForm
                                onSignedUp={continueSignedUp}
                                onRefusalChange={setRefused}
                            />
                        </div>
                    ) : (
                        <SignUpClosed />
                    )}
                </MainLandmark>
                <PageFooter />
            </div>
            <ProductAside />
        </div>
    );
}

/** "Sign-up is closed": the deployment takes no new accounts, with the way back to sign-in. */
function SignUpClosed() {
    const { t } = useTranslation(AUTH_NAMESPACE);
    return (
        <div className="mx-auto flex w-full max-w-100 flex-col items-start gap-4">
            <span
                aria-hidden="true"
                className="inline-flex size-10 items-center justify-center rounded-[0.625rem] bg-warn-bg text-warn-text"
            >
                <Ban className="size-[1.125rem]" />
            </span>
            <h1 className={PAGE_HEADING}>{t('signUpClosed.heading')}</h1>
            <p className="text-text-2">{t('signUpClosed.text')}</p>
            <p>
                <Link to={AuthPath.SignIn}>{t('signUpClosed.backToSignIn')}</Link>
            </p>
        </div>
    );
}
