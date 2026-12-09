import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import { useTranslation } from 'react-i18next';

/** Shown when a route fails in its loader or while rendering; "Try again" reruns it. */
export function RootErrorBoundary({ reset }: ErrorComponentProps) {
    const { t } = useTranslation();
    const router = useRouter();

    const retry = () => {
        reset();
        void router.invalidate();
    };

    return (
        <>
            <h1>{t('routeError.message')}</h1>
            <Button type="button" onClick={retry}>
                {t('routeError.retry')}
            </Button>
        </>
    );
}
