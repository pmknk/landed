import { Outlet, useMatches, useRouter } from '@tanstack/react-router';
import { Snackbar, type SnackbarVariant } from '@landed/design-system';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { MainLandmark, MainRefContext } from '../../shared/ui/MainLandmark';
import { AnnounceContext, type Announce } from '../../shared/lib/a11y/useAnnounce';

declare module '@tanstack/react-router' {
    interface StaticDataRouteOption {
        /**
         * The page draws its own landmarks, its header and footer outside `<main>`, so the
         * root layout does not wrap it in `<main>`; the page renders `MainLandmark` instead.
         */
        readonly ownLandmarks?: boolean;
    }
}

/** The snackbar on screen; `id` makes a repeated message a new snackbar with a new timer. */
interface SnackbarState {
    readonly id: number;
    readonly message: string;
    readonly variant: SnackbarVariant;
}

/** Gives focus to the page's `h1`, which is not focusable by itself. */
function focusHeading(main: HTMLElement | null): void {
    const heading = main?.querySelector('h1');
    if (!heading) return;
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus();
}

/**
 * The shell around every page (R18): a skip link, the page in `<main>`, one polite live
 * region, visually hidden, that `useAnnounce()` writes to, and the snackbar an announcement
 * asks for, shown at the bottom of the screen in its own labelled landmark. After each client-side navigation
 * focus moves to the new page's `h1`; on first load nothing is focused. A page whose route sets
 * `staticData.ownLandmarks` is not wrapped: once loaded, it draws its own `MainLandmark`
 * (its pending and error views are still wrapped).
 */
export function RootLayout() {
    const { t } = useTranslation();
    const router = useRouter();
    const mainRef = useRef<HTMLElement>(null);
    const ownLandmarks = useMatches({
        select: (matches) =>
            matches.some((match) => match.staticData.ownLandmarks && match.status === 'success'),
    });
    const [announcement, setAnnouncement] = useState('');
    const [snackbar, setSnackbar] = useState<SnackbarState | null>(null);
    const nextSnackbarId = useRef(0);

    const announce = useCallback<Announce>((message, options) => {
        setAnnouncement(message);
        const variant = options?.snackbar;
        if (variant === undefined) return;
        nextSnackbarId.current += 1;
        setSnackbar({ id: nextSnackbarId.current, message, variant });
    }, []);
    const dismissSnackbar = useCallback(() => setSnackbar(null), []);

    // Subscribes to the router, an outside source. The first load has no previous location.
    useEffect(
        () =>
            router.subscribe('onResolved', ({ fromLocation, pathChanged }) => {
                if (fromLocation && pathChanged) focusHeading(mainRef.current);
            }),
        [router],
    );

    // Moves focus itself: with <base href="/">, following "#main" would leave the page.
    const skipToMain = (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        mainRef.current?.focus();
    };

    return (
        <AnnounceContext value={announce}>
            <MainRefContext value={mainRef}>
                <a
                    href="#main"
                    onClick={skipToMain}
                    className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:bg-background focus:p-2"
                >
                    {t('skipLink')}
                </a>
                {ownLandmarks ? (
                    <Outlet />
                ) : (
                    <MainLandmark>
                        <Outlet />
                    </MainLandmark>
                )}
                <div role="status" aria-live="polite" className="sr-only">
                    {announcement}
                </div>
                {snackbar && (
                    <aside
                        aria-label={t('snackbar.region')}
                        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center p-4"
                    >
                        <Snackbar
                            key={snackbar.id}
                            className="max-w-[28rem]"
                            message={snackbar.message}
                            variant={snackbar.variant}
                            dismissLabel={t('snackbar.dismiss')}
                            onDismiss={dismissSnackbar}
                        />
                    </aside>
                )}
            </MainRefContext>
        </AnnounceContext>
    );
}
