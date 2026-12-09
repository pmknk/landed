import { Button } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

export interface LoadFailedProps {
    /** Asks again. */
    readonly onRetry: () => void;
}

/** The shell's error message with "Try again", for a page whose data could not be loaded. */
export function LoadFailed({ onRetry }: LoadFailedProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return (
        <div className="grid justify-items-start gap-3">
            <p>{t('routeError.message')}</p>
            <Button type="button" variant="outline" onClick={onRetry}>
                {t('routeError.retry')}
            </Button>
        </div>
    );
}
