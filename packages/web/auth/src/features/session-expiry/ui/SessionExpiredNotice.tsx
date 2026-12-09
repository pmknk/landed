import { Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';

/**
 * How long the empty region is in the page before its text: long enough for the browser to
 * expose the region to assistive technology first, as it does after a layout, so the text
 * that follows is a change in a known live region and is announced.
 */
const ANNOUNCE_DELAY_MS = 100;

/**
 * Why the person is asked to sign in again (R21): "Your session ended. Sign in to continue."
 * A polite `status` region, not an alert, and it never takes focus. Most screen readers
 * announce a live region only when its content changes after the region is in the page, so
 * the region comes with the page, empty, and the notice is put in it a moment later.
 */
export function SessionExpiredNotice() {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const [shown, setShown] = useState(false);

    // Schedules the one change that makes the region speak.
    useEffect(() => {
        const timer = setTimeout(() => setShown(true), ANNOUNCE_DELAY_MS);
        return () => clearTimeout(timer);
    }, []);

    return (
        <div role="status">
            {shown && (
                <div className="flex items-center gap-2.5 rounded-box border border-info-line bg-info-bg px-3.5 py-2.5 text-info-text">
                    <Clock3 aria-hidden="true" className="size-4 shrink-0" />
                    <span>{t('signIn.sessionEnded')}</span>
                </div>
            )}
        </div>
    );
}
