import { useTranslation } from 'react-i18next';

/** Shown while a route loads, so the screen is never blank. */
export function RootPending() {
    const { t } = useTranslation();
    return <p>{t('pending')}</p>;
}
