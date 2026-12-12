import type { PageSummary } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';

/** A page's state: Approved, Waiting for approval, Rejected, Waiting for first sync, Stale. */
export function PageStatusBadge({ page }: { readonly page: PageSummary }) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    if (page.status === 'pending')
        return (
            <Badge variant="warn" dot>
                {t('status.pending')}
            </Badge>
        );
    if (page.status === 'rejected') return <Badge variant="err">{t('status.rejected')}</Badge>;
    if (page.status === 'waitingForSync') {
        return <Badge variant="neutral">{t('status.waitingForSync')}</Badge>;
    }
    if (page.stale || page.syncError) return <Badge variant="neutral">{t('status.stale')}</Badge>;
    return (
        <Badge variant="ok" dot>
            {t('status.approved')}
        </Badge>
    );
}
