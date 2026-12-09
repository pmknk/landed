import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { useDocumentTitle } from '../lib/a11y/useDocumentTitle';
import { EmptyCard } from './EmptyCard';

export interface EmptyPageProps {
    /** The workspace the page belongs to, in the title. */
    readonly workspaceName: string;
    /** The page's name: its `h1` and the start of the title. */
    readonly title: string;
}

/**
 * A workspace page that shows nothing yet (spec app-shell, criteria 6, 7): the page's `h1`,
 * then one empty card. Titled "<page> – <workspace> – Landed". Drawn in the frame's `main`; the
 * breadcrumb "<workspace> / <page>" is the frame's, in its top bar.
 */
export function EmptyPage({ workspaceName, title }: EmptyPageProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('pageTitle', { page: title, workspace: workspaceName }));

    return (
        <div className="grid gap-6">
            <h1 className="text-h1 [overflow-wrap:anywhere]">{title}</h1>
            <EmptyCard />
        </div>
    );
}
