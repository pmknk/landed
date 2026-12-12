import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { PageSummary } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { ProjectTile, projectQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { Folder, Globe, Lock, Monitor, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    PAGE_ICON,
    PageSourceChip,
    PageStatusBadge,
    pageQueries,
    pageSourcePath,
} from '../../../entities/page';
import { AddPageDialog } from '../../../features/add-page';
import { pagePath } from '../../../shared/config/page-paths';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { timeAgo } from '../../../shared/lib/time-ago';

export interface WorkerPagesPanelProps {
    readonly workspaceId: string;
    readonly workerId: string;
    /** Opens a page after it was added. */
    readonly onOpenPage?: (pageId: string) => void;
}

/**
 * A worker's Pages tab: the pages whose copies come from it (its folders and the repositories
 * it reads), each with its source, where it shows and its state; "Add page"; and, beside them,
 * the folders the worker's owner allowed (read only: they are set on the machine with
 * `--pages-dir`) and how the sync goes.
 */
export function WorkerPagesPanel({ workspaceId, workerId, onOpenPage }: WorkerPagesPanelProps) {
    const { t, i18n } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const headingId = useId();
    const [adding, setAdding] = useState(false);
    const pages = useQuery({ ...pageQueries.list(api, workspaceId), refetchInterval: 10_000 }).data
        ?.pages;
    const folders = useQuery({
        ...pageQueries.folders(api, workspaceId, workerId),
        refetchInterval: 10_000,
    }).data;
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects ?? [];
    const worker = useQuery(workerQueries.list(api, workspaceId)).data?.workers.find(
        ({ id }) => id === workerId,
    );
    const mine = (pages ?? []).filter((page) => page.workerId === workerId);
    const now = Date.now();
    const size = mine.reduce((sum, page) => sum + page.size, 0);
    const lastSync = mine
        .map(({ lastSyncedAt }) => lastSyncedAt)
        .filter((at): at is string => at !== null)
        .sort()
        .at(-1);

    return (
        <div className="flex flex-wrap items-start gap-6">
            <section
                aria-labelledby={headingId}
                className="flex min-w-0 flex-[2_1_40rem] flex-col gap-4"
            >
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                        <h2 id={headingId} className="text-h2">
                            {t('workerPages.heading')}
                        </h2>
                        <p className="text-small text-muted-foreground">
                            {t('workerPages.subline')}
                        </p>
                    </div>
                    <Button type="button" onClick={() => setAdding(true)}>
                        <Plus aria-hidden="true" />
                        {t('workerPages.add')}
                    </Button>
                </div>
                {pages === undefined ? (
                    <span aria-hidden="true" className="m-skel h-40 w-full rounded-box" />
                ) : mine.length === 0 ? (
                    <p className="rounded-box border border-dashed border-line-3 px-5 py-10 text-center text-muted-foreground">
                        {t('workerPages.empty')}
                    </p>
                ) : (
                    <div className="overflow-x-auto rounded-box border border-line">
                        <table className="w-full text-start text-body">
                            <thead className="bg-surface text-small text-muted-foreground">
                                <tr>
                                    <th className="px-4 py-2.5 text-start font-medium">
                                        {t('workerPages.page')}
                                    </th>
                                    <th className="px-4 py-2.5 text-start font-medium">
                                        {t('workerPages.source')}
                                    </th>
                                    <th className="px-4 py-2.5 text-start font-medium">
                                        {t('workerPages.shownIn')}
                                    </th>
                                    <th className="px-4 py-2.5 text-start font-medium">
                                        {t('workerPages.status')}
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                                {mine.map((page) => (
                                    <PageRow
                                        key={page.id}
                                        page={page}
                                        workerName={worker?.name ?? ''}
                                        projects={projects}
                                        now={now}
                                        locale={i18n.language}
                                    />
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
            <aside className="flex min-w-0 flex-[1_1_18rem] flex-col gap-4">
                <section className="flex flex-col gap-3 rounded-box border border-line px-4 py-3.5">
                    <h2 className="flex items-center gap-2 font-semibold">
                        {t('workerPages.allowed')}
                        <Badge variant="neutral">{t('workerPages.readOnly')}</Badge>
                    </h2>
                    {folders && folders.dirs.length > 0 ? (
                        <ul className="flex flex-col gap-1.5">
                            {folders.dirs.map((dir) => {
                                const count = mine.filter(
                                    ({ source }) =>
                                        source.kind === 'workerFolder' && source.dir === dir.dir,
                                ).length;
                                return (
                                    <li
                                        key={dir.dir}
                                        className="flex items-center gap-2 rounded-ctl border border-line px-2.5 py-2"
                                    >
                                        <Folder
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        <code
                                            className="min-w-0 flex-1 truncate font-mono text-mono-sm"
                                            title={dir.dir}
                                        >
                                            {dir.dir}
                                        </code>
                                        <span className="text-caption text-muted-foreground">
                                            {dir.error ?? t('workerPages.pageCount', { count })}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {t('workerPages.noDirs')}
                        </p>
                    )}
                    <p className="flex gap-2 text-small text-muted-foreground">
                        <Lock aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                        {t('workerPages.allowedHint')}
                    </p>
                    <pre className="overflow-x-auto rounded-ctl bg-[#16181d] px-3 py-2.5 font-mono text-[0.75rem] leading-5 text-[#e4e5e9]">
                        {[
                            '$ landed worker \\',
                            ...(folders?.dirs.length
                                ? folders.dirs.map(({ dir }) => dir)
                                : ['~/landed-pages']
                            ).map(
                                (dir, index, all) =>
                                    `    --pages-dir ${dir}${index < all.length - 1 || worker?.terminal ? ' \\' : ''}`,
                            ),
                            ...(worker?.terminal ? ['    --allow-terminal'] : []),
                        ].join('\n')}
                    </pre>
                </section>
                <section className="flex flex-col gap-2 rounded-box border border-line px-4 py-3.5">
                    <h2 className="font-semibold">{t('workerPages.sync')}</h2>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-small">
                        <dt className="text-muted-foreground">{t('workerPages.watching')}</dt>
                        <dd>
                            {t('workerPages.watchingValue', {
                                folders: folders?.dirs.length ?? 0,
                                pages: mine.length,
                            })}
                        </dd>
                        <dt className="text-muted-foreground">{t('workerPages.lastSync')}</dt>
                        <dd>{lastSync ? timeAgo(lastSync, now, i18n.language) : '—'}</dd>
                        <dt className="text-muted-foreground">{t('workerPages.copy')}</dt>
                        <dd>
                            {t('workerPages.copyValue', {
                                count: mine.length,
                                size: `${(size / 1024 / 1024).toFixed(size > 100_000 ? 1 : 2)} MB`,
                            })}
                        </dd>
                    </dl>
                    <p className="text-small text-muted-foreground">
                        {t('workerPages.copyHint', { worker: worker?.name ?? '' })}
                    </p>
                </section>
            </aside>
            <AddPageDialog
                workspaceId={workspaceId}
                workerId={workerId}
                open={adding}
                onOpenChange={setAdding}
                onAdded={(page) => onOpenPage?.(page.id)}
            />
        </div>
    );
}

function PageRow({
    page,
    workerName,
    projects,
    now,
    locale,
}: {
    readonly page: PageSummary;
    readonly workerName: string;
    readonly projects: readonly { id: string; name: string; key: string }[];
    readonly now: number;
    readonly locale: string;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const Icon = PAGE_ICON[page.icon];
    const path = pageSourcePath(page.source);
    const pinned = projects.filter(({ id }) => page.placements.projectIds.includes(id));
    const nowhere = !page.placements.onWorker && pinned.length === 0 && !page.placements.workspace;
    let note: string | null = null;
    if (page.syncError) note = page.syncError;
    else if (page.status === 'pending' && page.approvedVersion !== null) {
        note = t('workerPages.newPermission', { version: page.approvedVersion });
    } else if (page.status === 'pending') note = t('workerPages.newPage');
    else if (page.lastSyncedAt) {
        note = t('workerPages.synced', { when: timeAgo(page.lastSyncedAt, now, locale) });
    }
    return (
        <tr className="align-top">
            <td className="min-w-[13rem] px-4 py-3">
                <div className="flex gap-3">
                    <span className="flex size-8 flex-none items-center justify-center rounded-[8px] bg-muted-bg text-primary">
                        <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-0">
                        <Link
                            to={pagePath(page.id)}
                            className="font-semibold text-foreground no-underline hover:underline"
                        >
                            {page.title}
                        </Link>
                        {page.description && (
                            <p className="text-small text-muted-foreground">{page.description}</p>
                        )}
                    </div>
                </div>
            </td>
            <td className="px-4 py-3">
                <div className="flex flex-col items-start gap-1">
                    <PageSourceChip source={page.source} workerName={workerName} />
                    {path && (
                        <code className="font-mono text-mono-sm whitespace-nowrap text-text-2">
                            {path}
                        </code>
                    )}
                </div>
            </td>
            <td className="px-4 py-3 text-small">
                {nowhere ? (
                    <span className="text-muted-foreground">{t('workerPages.nowhere')}</span>
                ) : (
                    <ul className="flex flex-col gap-1">
                        {page.placements.onWorker && (
                            <li className="flex items-center gap-1.5 whitespace-nowrap">
                                <Monitor
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                />
                                {workerName}
                            </li>
                        )}
                        {pinned.map((project) => (
                            <li
                                key={project.id}
                                className="flex items-center gap-1.5 whitespace-nowrap"
                            >
                                <ProjectTile project={project} size="sm" />
                                {project.name}
                            </li>
                        ))}
                        {page.placements.workspace && (
                            <li className="flex items-center gap-1.5 whitespace-nowrap">
                                <Globe
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                />
                                {t('workerPages.workspace')}
                            </li>
                        )}
                    </ul>
                )}
            </td>
            <td className="px-4 py-3">
                <div className="flex flex-col items-start gap-1">
                    <PageStatusBadge page={page} />
                    {note && <span className="text-small text-muted-foreground">{note}</span>}
                </div>
            </td>
        </tr>
    );
}
