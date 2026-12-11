import type { ItemChange } from '@landed/contracts';
import { Badge, type BadgeProps } from '@landed/design-system';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { Code } from './Code';
import { RailCard } from './RailCard';

const STATE_VARIANT: Record<ItemChange['state'], BadgeProps['variant']> = {
    open: 'info',
    pushed: 'neutral',
    merged: 'ok',
    closed: 'err',
};

export interface ChangeCardProps {
    readonly change: ItemChange;
}

/**
 * "Changes in PR #12": the pull request (a link, opening in a new tab), its state (open,
 * merged, closed, or the branch only pushed), the branch and when Landed last wrote it.
 */
export function ChangeCard({ change }: ChangeCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const number = change.pr?.number;
    return (
        <RailCard
            title={number == null ? t('change.cardBranch') : t('change.cardTitle', { number })}
        >
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant={STATE_VARIANT[change.state]} dot>
                    {t(`change.state.${change.state}`)}
                </Badge>
                {change.pr !== null && change.pr.url !== '' && (
                    <a
                        href={change.pr.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-small text-link underline underline-offset-3"
                    >
                        {number == null ? t('change.openPr') : t('change.prLink', { number })}
                        <ExternalLink aria-hidden="true" className="size-3" />
                        <span className="sr-only">{t('opensInNewTab')}</span>
                    </a>
                )}
            </div>
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small">
                <dt className="text-muted-foreground">{t('change.branch')}</dt>
                <dd className="[overflow-wrap:anywhere]">
                    <Code>{change.branch}</Code>
                </dd>
                <dt className="text-muted-foreground">{t('change.what')}</dt>
                <dd className="[overflow-wrap:anywhere]">{change.title}</dd>
                <dt className="text-muted-foreground">{t('change.updated')}</dt>
                <dd>{new Date(change.updatedAt).toLocaleString()}</dd>
            </dl>
            <p className="text-small text-text-2">{t(`change.note.${change.state}`)}</p>
        </RailCard>
    );
}
