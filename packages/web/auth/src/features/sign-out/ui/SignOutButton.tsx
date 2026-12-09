import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SafeReturnPath } from '@landed/contracts';
import { Button, DropdownMenuItem } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { sessionEndOf } from '../../../entities/session';
import { SIGN_OUT_MUTATION_KEY } from '../../../shared/api/auth-query-key';
import { AuthPath } from '../../../shared/config/auth-path';
import { SignInSearchParam } from '../../../shared/config/sign-in-search-param';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';
import { useSignOut } from '../api/sign-out.mutation';

/**
 * "Sign out" (R10): ends the session on the server, clears the client cache and goes to the
 * sign-in page with no `returnTo` and no notice. While pending it shows its loading state and
 * a second press does nothing. A 401 means the session had already ended: there is nothing
 * left to end, so that is signed out too, with no notice (session-guard criterion 8;
 * `watchSessionEnd` leaves it alone). Any other failure keeps the person signed in, and they
 * hear why (TRD S27). Other domains' pages get it through a slot filled in `apps/web`
 * (ADR 0017): `variant` picks the look, `returnTo` where signing in again leads. Pending is
 * read from the mutation cache, so a Sign out drawn again while one is under way (a menu
 * opened again) shows it too and sends nothing more.
 */
export const SignOutButtonVariant = {
    /** An outlined button (the default, the signed-in page's look). */
    Button: 'button',
    /** The design system's link look, for a footer; still a `button` element. */
    Link: 'link',
    /**
     * An item of a design-system `DropdownMenu` (the workspace frame's account menu): a
     * `menuitem` that keeps the menu open while pending and after a failure.
     */
    MenuItem: 'menu-item',
} as const;
export type SignOutButtonVariant = (typeof SignOutButtonVariant)[keyof typeof SignOutButtonVariant];

/** The design-system button variant behind each button look. */
const BUTTON_VARIANT = {
    [SignOutButtonVariant.Button]: 'outline',
    [SignOutButtonVariant.Link]: 'link',
} as const satisfies Record<
    Exclude<SignOutButtonVariant, typeof SignOutButtonVariant.MenuItem>,
    'outline' | 'link'
>;

export interface SignOutButtonProps {
    /** How it looks; `button` by default (ADR 0017). */
    readonly variant?: SignOutButtonVariant;
    /**
     * Where to come back to after signing in again: kept as the sign-in page's `returnTo`
     * when it is a safe same-origin path (`SafeReturnPath`), ignored otherwise.
     */
    readonly returnTo?: string;
}

export function SignOutButton({
    variant = SignOutButtonVariant.Button,
    returnTo,
}: SignOutButtonProps = {}) {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const announce = useAnnounce();
    const signingOut = useIsMutating({ mutationKey: SIGN_OUT_MUTATION_KEY }) > 0;
    const signOut = useSignOut({
        onSuccess: signedOut,
        onError: (error) => {
            if (sessionEndOf(error)) signedOut();
            else announce(t('signOut.failed'), { snackbar: 'err' });
        },
    });
    const pending = signOut.isPending || signingOut;

    function signedOut(): void {
        queryClient.clear();
        const safeReturnTo = SafeReturnPath.parse(returnTo);
        void navigate({
            to: AuthPath.SignIn,
            search: safeReturnTo ? { [SignInSearchParam.ReturnTo]: safeReturnTo } : undefined,
        });
    }

    function press(): void {
        if (!pending) signOut.mutate();
    }

    if (variant === SignOutButtonVariant.MenuItem) {
        return (
            <DropdownMenuItem
                loading={pending}
                loadingLabel={t('signOut.pending')}
                onSelect={(event) => {
                    // The menu stays open: the pending state and a failure are seen where they
                    // happen; success leaves the page.
                    event.preventDefault();
                    press();
                }}
            >
                {t('signOut.submit')}
            </DropdownMenuItem>
        );
    }

    return (
        <Button
            type="button"
            variant={BUTTON_VARIANT[variant]}
            className={variant === SignOutButtonVariant.Link ? 'text-small font-normal' : undefined}
            loading={pending}
            loadingLabel={t('signOut.pending')}
            onClick={press}
        >
            {t('signOut.submit')}
        </Button>
    );
}
