import { useQuery } from '@tanstack/react-query';
import { Role, type PageSummary } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import { projectQueries } from '@landed/web-projects';
import {
    COMMON_NAMESPACE,
    FILLS_FRAME,
    LoadFailed,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
    WorkspacePath,
} from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { Lock, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    PAGE_ICON,
    PageSourceChip,
    PageStatusBadge,
    pageQueries,
    pageSourcePath,
    permissionText,
} from '../../../entities/page';
import { PinToProjectMenu, PinToWorkspaceButton } from '../../../features/pin-page';
import { pagePath, workerPagesPath } from '../../../shared/config/page-paths';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { timeAgo } from '../../../shared/lib/time-ago';
import { PageFrame } from '../../../features/page-frame';
import { EditPageDialog } from './EditPageDialog';

export interface PageViewPageProps {
    readonly workspaceId: string;
    readonly pageId: string;
}

/**
 * `/pages/$pageId`: a page in its sandboxed frame, under a header with where it comes from,
 * when it was last synced, its state, and "Pin to project" / "Pin to workspace". A grey banner
 * says when the copy may be old (its worker is offline, or the last copy failed); the footer
 * says in plain words what the page may read.
 */
export function PageViewPage({ workspaceId, pageId }: PageViewPageProps) {
    const { t, i18n } = useTranslation(PAGES_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const { role } = useShownWorkspace();
    const admin = role === Role.enum.Owner || role === Role.enum.Admin;
    const list = useQuery({ ...pageQueries.list(api, workspaceId), refetchInterval: 15_000 });
    const workers = useQuery(workerQueries.list(api, workspaceId)).data?.workers ?? [];
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects ?? [];
    const [editing, setEditing] = useState(false);
    const page = list.data?.pages.find(({ id }) => id === pageId);
    const worker = workers.find(({ id }) => id === page?.workerId);
    useDocumentTitle(page ? page.title : t('title'));
    usePageBreadcrumb(
        page
            ? [
                  ...(worker && page.placements.onWorker
                      ? [
                            { label: worker.name, to: `${WorkspacePath.Workers}/${worker.id}` },
                            { label: t('nav.pages'), to: workerPagesPath(worker.id) },
                        ]
                      : []),
                  { label: page.title, to: pagePath(page.id) },
              ]
            : undefined,
    );

    if (list.isError) return <LoadFailed onRetry={() => void list.refetch()} />;
    if (!list.data) {
        return (
            <div aria-busy="true">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
            </div>
        );
    }
    if (!page) return <p className="text-muted-foreground">{t('view.notFound')}</p>;

    const Icon = PAGE_ICON[page.icon];
    const path = pageSourcePath(page.source);
    const now = Date.now();
    const projectName = (key: string) =>
        projects.find((one) => [one.key, one.name].includes(key))?.name ?? key;
    const preview = page.approvedVersion === null;
    const permissions = preview ? (page.pendingPermissions ?? []) : page.permissions;
    const allowed = permissions.map((permission) => {
        const { title } = permissionText(t, permission, {
            projectName,
            workerName: worker?.name ?? '',
        });
        // Mid-sentence in "This page can …": "read tickets in web-app".
        return title.charAt(0).toLowerCase() + title.slice(1);
    });

    return (
        <div
            {...FILLS_FRAME}
            className="-mx-4 -mt-4 -mb-4 flex min-h-[40rem] flex-col overflow-hidden min-[51.25rem]:-mx-8 min-[51.25rem]:-mt-7 min-[51.25rem]:-mb-10 min-[51.25rem]:min-h-0 min-[51.25rem]:flex-1"
        >
            <header className="flex flex-wrap items-start gap-3 border-b border-line px-6 py-5">
                <span className="flex size-10 flex-none items-center justify-center rounded-[10px] bg-info-bg text-primary">
                    <Icon aria-hidden="true" className="size-5" />
                </span>
                <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2">
                    <h1 className="text-h1 tracking-[-0.015em]">{page.title}</h1>
                    <div className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
                        <PageSourceChip source={page.source} workerName={worker?.name} />
                        {path && (
                            <code className="rounded-[6px] bg-muted-bg px-2 py-0.5 font-mono text-mono-sm text-text-2">
                                {path}
                            </code>
                        )}
                        {page.lastSyncedAt && (
                            <span className="inline-flex items-center gap-1">
                                <RefreshCw aria-hidden="true" className="size-3.5" />
                                {t('view.lastSynced', {
                                    when: timeAgo(page.lastSyncedAt, now, i18n.language),
                                })}
                            </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <PageStatusBadge page={page} />
                    </div>
                </div>
                <div className="flex flex-wrap gap-2">
                    {page.canEdit && <PinToProjectMenu workspaceId={workspaceId} page={page} />}
                    {admin && <PinToWorkspaceButton workspaceId={workspaceId} page={page} />}
                    {page.canEdit && page.source.kind === 'landed' && (
                        <button
                            type="button"
                            onClick={() => setEditing(true)}
                            className="inline-flex h-8 items-center rounded-ctl border border-line px-3 text-small font-medium hover:bg-muted-bg"
                        >
                            {t('view.edit')}
                        </button>
                    )}
                </div>
            </header>
            <Banners page={page} workerName={worker?.name} />
            <div className="relative flex min-h-[28rem] flex-1 flex-col">
                {page.latestVersion === null ? (
                    <p className="m-auto text-muted-foreground">{t('view.waitingForSync')}</p>
                ) : (
                    <PageFrame
                        workspaceId={workspaceId}
                        page={page}
                        pending={preview}
                        className="min-h-[28rem] flex-1"
                    />
                )}
            </div>
            <footer className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-2.5 text-small text-muted-foreground">
                <Lock aria-hidden="true" className="size-3.5" />
                <span className="flex-1">
                    {allowed.length > 0
                        ? t('view.sandboxCan', { what: allowed.join(', ') })
                        : t('view.sandboxNothing')}
                </span>
            </footer>
            {page.source.kind === 'landed' && editing && (
                <EditPageDialog
                    workspaceId={workspaceId}
                    page={page}
                    open={editing}
                    onOpenChange={setEditing}
                />
            )}
        </div>
    );
}

function Banners({
    page,
    workerName,
}: {
    readonly page: PageSummary;
    readonly workerName?: string;
}) {
    const { t, i18n } = useTranslation(PAGES_NAMESPACE);
    const banners = [];
    if (page.approvedVersion === null && page.latestVersion !== null) {
        banners.push(
            <p
                key="pending"
                className="flex items-center gap-2 bg-warn-bg px-6 py-2 text-small text-warn-text"
            >
                <ShieldCheck aria-hidden="true" className="size-4" />
                {t('view.previewPending')}
            </p>,
        );
    } else if (page.status === 'pending') {
        banners.push(
            <p
                key="newer"
                className="flex items-center gap-2 bg-warn-bg px-6 py-2 text-small text-warn-text"
            >
                <ShieldCheck aria-hidden="true" className="size-4" />
                {t('view.newerPending', { version: page.approvedVersion })}
            </p>,
        );
    }
    if (page.stale && page.lastSyncedAt) {
        banners.push(
            <p
                key="stale"
                className="flex items-center gap-2 bg-muted-bg px-6 py-2 text-small text-text-2"
            >
                <Badge variant="neutral">{t('status.stale')}</Badge>
                {t('view.staleBanner', {
                    worker: workerName ?? '',
                    when: timeAgo(page.lastSyncedAt, Date.now(), i18n.language),
                })}
            </p>,
        );
    }
    if (page.syncError) {
        banners.push(
            <p
                key="error"
                className="flex items-center gap-2 bg-muted-bg px-6 py-2 text-small text-text-2"
            >
                <TriangleAlert aria-hidden="true" className="size-4" />
                {t('view.syncError', { error: page.syncError })}
            </p>,
        );
    }
    return banners.length > 0 ? <div>{banners}</div> : null;
}
