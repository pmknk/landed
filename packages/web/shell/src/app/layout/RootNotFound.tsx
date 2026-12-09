import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

/** Shown for a path no route matches, with a way back to the signed-in page. */
export function RootNotFound() {
    const { t } = useTranslation();
    return (
        <>
            <h1>{t('notFound.heading')}</h1>
            <Link to="/">{t('notFound.home')}</Link>
        </>
    );
}
