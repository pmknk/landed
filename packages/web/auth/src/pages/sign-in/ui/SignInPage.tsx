import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    COMMON_NAMESPACE,
    MainLandmark,
    PageFooter,
    PageHeader,
    useDocumentTitle,
} from '@landed/web-shell';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { AuthPath } from '../../../shared/config/auth-path';
import { PAGE_GUTTER, PAGE_HEADING } from '../../../shared/ui/page-gutter';
import { PasswordSignInForm } from '../../../features/sign-in';
import { SessionExpiredNotice } from '../../../features/session-expiry';
import { landingPath } from '../lib/landing-path';
import { ProductAside } from '../../../widgets/product-aside';

export interface SignInPageProps {
    /** Whether new accounts may be created (`AuthConfig.signup`): shows "Create an account". */
    readonly signupOpen: boolean;
    /** Where to go once signed in, already checked safe (`SignInSearch`); `/` without it. */
    readonly returnTo?: string;
    /** The person was sent here because their session ended: shows the notice (R21). */
    readonly sessionEnded?: boolean;
}

/**
 * `/sign-in` (R1, R18): the header, `main` with the one `h1` and the form column, and the
 * footer, then the product aside: beside them while both fit (900 px), after them below that.
 * "New here? Create an account" stands under the `h1` while the deployment allows sign-up.
 * Nothing is focused on load. The title starts with "Error: " while the form shows a
 * refusal (R4). After an ended session a polite notice stands above the form (R21). Once
 * signed in, the cache of any earlier session is cleared and the person goes to `returnTo`,
 * or to `/` (R7).
 */
export function SignInPage({ signupOpen, returnTo, sessionEnded = false }: SignInPageProps) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const queryClient = useQueryClient();
    const router = useRouter();
    const [refused, setRefused] = useState(false);
    const title = t('signIn.title');
    useDocumentTitle(refused ? t('errorTitle', { ns: COMMON_NAMESPACE, title }) : title);

    function continueSignedIn(): void {
        queryClient.clear();
        void router.navigate({ href: landingPath(returnTo) });
    }

    return (
        <div className="flex min-h-dvh flex-wrap bg-surface min-[56.25rem]:h-dvh min-[56.25rem]:overflow-hidden">
            <div
                className={`flex min-w-0 flex-[999_1_32.5rem] flex-col gap-10 bg-background py-7 min-[56.25rem]:h-dvh min-[56.25rem]:overflow-y-auto ${PAGE_GUTTER}`}
            >
                <PageHeader />
                <MainLandmark className="m-page flex flex-1 items-center">
                    <div className="mx-auto flex w-full max-w-100 flex-col gap-7">
                        <div className="flex flex-col gap-1.5">
                            <h1 className={PAGE_HEADING}>{t('signIn.heading')}</h1>
                            {signupOpen && (
                                <p className="text-muted-foreground">
                                    {t('signIn.newHere')}{' '}
                                    <Link to={AuthPath.SignUp}>{t('signIn.createAccount')}</Link>
                                </p>
                            )}
                        </div>
                        {sessionEnded && <SessionExpiredNotice />}
                        <PasswordSignInForm
                            onSignedIn={continueSignedIn}
                            onRefusalChange={setRefused}
                        />
                    </div>
                </MainLandmark>
                <PageFooter />
            </div>
            <ProductAside />
        </div>
    );
}
