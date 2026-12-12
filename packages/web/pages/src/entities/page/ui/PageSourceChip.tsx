import type { PageSource } from '@landed/contracts';
import { FolderGit2, PanelsTopLeft, Monitor } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';

/** Where a page comes from, as a small chip: "Worker folder · mac-studio", "Repository · web-app". */
export function PageSourceChip({
    source,
    workerName,
}: {
    readonly source: PageSource;
    readonly workerName?: string | undefined;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const Icon =
        source.kind === 'workerFolder'
            ? Monitor
            : source.kind === 'repository'
              ? FolderGit2
              : PanelsTopLeft;
    const label =
        source.kind === 'workerFolder'
            ? t('source.workerFolder', { worker: workerName ?? '…' })
            : source.kind === 'repository'
              ? t('source.repository', { repository: source.repositoryKey })
              : t('source.landed');
    return (
        <span className="inline-flex items-center whitespace-nowrap gap-1.5 rounded-[6px] bg-info-bg px-2 py-0.5 text-small font-medium text-info-text">
            <Icon aria-hidden="true" className="size-3.5" />
            {label}
        </span>
    );
}

/** The folder a page comes from: `~/landed-pages/grafana`, `.landed/pages/release-board`. */
export function pageSourcePath(source: PageSource): string | null {
    if (source.kind === 'workerFolder') return `${source.dir.replace(/\/+$/, '')}/${source.folder}`;
    if (source.kind === 'repository') return `.landed/pages/${source.folder}`;
    return null;
}
