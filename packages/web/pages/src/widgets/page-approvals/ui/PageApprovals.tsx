import { useQuery } from '@tanstack/react-query';
import { permissionKey, type PageSummary } from '@landed/contracts';
import { Badge, Button, Input } from '@landed/design-system';
import { projectQueries } from '@landed/web-projects';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { Check, Eye, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    PAGE_ICON,
    PageSourceChip,
    pageQueries,
    pageSourcePath,
    permissionText,
} from '../../../entities/page';
import { useReviewPage } from '../../../features/review-page';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { lineDiff } from '../../../shared/lib/line-diff';
import { timeAgo } from '../../../shared/lib/time-ago';
import { PageFrame } from '../../../features/page-frame';
import { usePendingPages } from '../model/usePendingPages';

/**
 * Inbox › Approvals: the pages waiting for an Owner's or an Admin's approval, and the one
 * picked beside them — what it may do in plain words (new permissions highlighted), its
 * page.json diff, a sandboxed preview of the waiting version, and Approve / Reject.
 */
export function PageApprovals({ workspaceId }: { readonly workspaceId: string }) {
    const { t, i18n } = useTranslation(PAGES_NAMESPACE);
    const pending = usePendingPages(workspaceId);
    const [picked, setPicked] = useState<string | undefined>();
    const workers = useQuery(workerQueries.list(useApiClient(), workspaceId)).data?.workers ?? [];
    const shown = pending?.find(({ id }) => id === picked) ?? pending?.[0];
    const now = Date.now();
    if (pending === undefined)
        return <span aria-hidden="true" className="m-skel h-40 w-full rounded-box" />;
    return (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)]">
            <div className="flex flex-col gap-3">
                {pending.length === 0 ? (
                    <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                        {t('approvals.empty')}
                    </p>
                ) : (
                    <ul className="flex flex-col overflow-hidden rounded-box border border-line">
                        {pending.map((page) => {
                            const Icon = PAGE_ICON[page.icon];
                            const more = page.approvedVersion !== null;
                            const selected = page.id === shown?.id;
                            const worker = workers.find(({ id }) => id === page.workerId);
                            return (
                                <li key={page.id} className="border-b border-line last:border-b-0">
                                    <button
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => setPicked(page.id)}
                                        className={`flex w-full gap-3 px-3.5 py-3 text-start hover:bg-muted-bg/60 ${selected ? 'bg-info-bg/40 shadow-[inset_3px_0_0_var(--primary)]' : ''}`}
                                    >
                                        <span className="flex size-8 flex-none items-center justify-center rounded-[8px] bg-muted-bg text-primary">
                                            <Icon aria-hidden="true" className="size-4" />
                                        </span>
                                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                                            <span className="flex items-baseline justify-between gap-2">
                                                <span className="truncate font-semibold">
                                                    {more
                                                        ? t('approvals.asksMore', {
                                                              title: page.title,
                                                          })
                                                        : t('approvals.newPage', {
                                                              title: page.title,
                                                          })}
                                                </span>
                                                <span className="shrink-0 text-caption text-muted-foreground">
                                                    {timeAgo(
                                                        page.lastSyncedAt ?? page.createdAt,
                                                        now,
                                                        i18n.language,
                                                    )}
                                                </span>
                                            </span>
                                            <span className="truncate text-small text-muted-foreground">
                                                {[
                                                    t('approvals.kind'),
                                                    page.source.kind === 'repository'
                                                        ? t('source.repository', {
                                                              repository: page.source.repositoryKey,
                                                          })
                                                        : worker?.name,
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </span>
                                            <span>
                                                <Badge variant={more ? 'warn' : 'info'}>
                                                    {more
                                                        ? t('approvals.permissionChange')
                                                        : t('approvals.newBadge')}
                                                </Badge>
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
                <p className="text-small text-muted-foreground">{t('approvals.hint')}</p>
            </div>
            {shown && <ApprovalDetail key={shown.id} workspaceId={workspaceId} page={shown} />}
        </div>
    );
}

function ApprovalDetail({
    workspaceId,
    page,
}: {
    readonly workspaceId: string;
    readonly page: PageSummary;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const review = useQuery(pageQueries.review(api, workspaceId, page.id)).data;
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects ?? [];
    const worker = useQuery(workerQueries.list(api, workspaceId)).data?.workers.find(
        ({ id }) => id === page.workerId,
    );
    const decide = useReviewPage(workspaceId, page.id);
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const Icon = PAGE_ICON[page.icon];
    const path = pageSourcePath(page.source);
    const projectName = (key: string) =>
        projects.find((one) => [one.key, one.name].includes(key))?.name ?? key;
    const pendingVersion = review?.pending;
    const before = review?.approved;
    const had = new Set((before?.manifest.permissions ?? []).map(permissionKey));
    const asks = pendingVersion?.manifest.permissions ?? [];
    const added = asks.filter((permission) => !had.has(permissionKey(permission)));
    const kept = asks.filter((permission) => had.has(permissionKey(permission)));
    const names = { projectName, workerName: worker?.name ?? '' };

    const act = (decision: 'approve' | 'reject') => {
        if (!pendingVersion) return;
        decide.mutate(
            { version: pendingVersion.number, decision, ...(reason ? { reason } : {}) },
            {
                onSuccess: () =>
                    announce(
                        t(decision === 'approve' ? 'approvals.approved' : 'approvals.rejected'),
                    ),
                onError: () => announce(t('approvals.failed')),
            },
        );
    };

    return (
        <section
            aria-label={page.title}
            className="flex flex-col overflow-hidden rounded-panel border border-line"
        >
            <header className="flex flex-wrap items-start gap-3 border-b border-line px-5 py-4">
                <span className="flex size-9 flex-none items-center justify-center rounded-[9px] bg-info-bg text-primary">
                    <Icon aria-hidden="true" className="size-4.5" />
                </span>
                <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1.5">
                    <h2 className="text-h2">
                        {before
                            ? t('approvals.asksMore', { title: page.title })
                            : t('approvals.newPage', { title: page.title })}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                        <PageSourceChip source={page.source} workerName={worker?.name} />
                        {path && (
                            <code className="rounded-[6px] bg-muted-bg px-2 py-0.5 font-mono text-mono-sm">
                                {path}
                            </code>
                        )}
                        {pendingVersion && (
                            <code className="rounded-[6px] bg-muted-bg px-2 py-0.5 font-mono text-mono-sm">
                                {before
                                    ? `v${before.number} → v${pendingVersion.number}`
                                    : `v${pendingVersion.number}`}
                            </code>
                        )}
                    </div>
                    <p className="text-small text-muted-foreground">
                        {before
                            ? t('approvals.untilKeeps', { version: before.number })
                            : t('approvals.untilHidden')}
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={decide.isPending || !pendingVersion}
                        onClick={() => (rejecting ? act('reject') : setRejecting(true))}
                    >
                        <X aria-hidden="true" />
                        {rejecting ? t('approvals.confirmReject') : t('approvals.reject')}
                    </Button>
                    <Button
                        type="button"
                        disabled={decide.isPending || !pendingVersion}
                        onClick={() => act('approve')}
                    >
                        <Check aria-hidden="true" />
                        {t('approvals.approve', { version: pendingVersion?.number ?? '' })}
                    </Button>
                </div>
                {rejecting && (
                    <label className="grid w-full gap-1.5">
                        <span className="text-small font-medium">{t('approvals.reason')}</span>
                        <Input
                            value={reason}
                            maxLength={500}
                            onChange={(event) => setReason(event.target.value)}
                        />
                    </label>
                )}
            </header>
            <div className="grid gap-6 p-5 xl:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-5">
                    <section className="flex flex-col gap-2">
                        <h3 className="font-semibold">{t('approvals.canDo')}</h3>
                        {asks.length === 0 && (
                            <p className="text-small text-muted-foreground">
                                {t('approvals.nothing')}
                            </p>
                        )}
                        <ul className="flex flex-col gap-2">
                            {added.map((permission) => {
                                const text = permissionText(t, permission, names);
                                return (
                                    <li
                                        key={permissionKey(permission)}
                                        className="flex gap-2.5 rounded-box border border-ok-line bg-ok-bg px-3.5 py-2.5"
                                    >
                                        <Plus
                                            aria-hidden="true"
                                            className="mt-0.5 size-4 flex-none text-ok"
                                        />
                                        <span className="flex-1">
                                            <span className="block font-medium">{text.title}</span>
                                            <span className="block text-small text-text-2">
                                                {text.detail}
                                            </span>
                                        </span>
                                        <span className="text-caption font-semibold text-ok-text">
                                            {t('approvals.new')}
                                        </span>
                                    </li>
                                );
                            })}
                            {kept.map((permission) => {
                                const text = permissionText(t, permission, names);
                                return (
                                    <li
                                        key={permissionKey(permission)}
                                        className="flex gap-2.5 rounded-box border border-line px-3.5 py-2.5"
                                    >
                                        <Check
                                            aria-hidden="true"
                                            className="mt-0.5 size-4 flex-none text-muted-foreground"
                                        />
                                        <span className="flex-1">
                                            <span className="block font-medium">{text.title}</span>
                                            <span className="block text-small text-muted-foreground">
                                                {text.detail}
                                            </span>
                                        </span>
                                        <span className="text-caption text-muted-foreground">
                                            {t('approvals.alreadyAllowed')}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                    <section className="flex flex-col gap-2">
                        <h3 className="font-semibold">
                            page.json{' '}
                            {before && pendingVersion && (
                                <span className="text-small font-normal text-muted-foreground">
                                    v{before.number} → v{pendingVersion.number}
                                </span>
                            )}
                        </h3>
                        <pre className="overflow-x-auto rounded-box border border-line bg-surface py-2 font-mono text-[0.75rem] leading-5">
                            {lineDiff(before?.pageJson ?? '', pendingVersion?.pageJson ?? '').map(
                                (line, index) => (
                                    <div
                                        key={index}
                                        className={`px-3 ${line.kind === 'added' ? 'bg-ok-bg text-ok-text' : line.kind === 'removed' ? 'bg-err-bg text-err-text' : ''}`}
                                    >
                                        <span
                                            aria-hidden="true"
                                            className="inline-block w-4 select-none"
                                        >
                                            {line.kind === 'added'
                                                ? '+'
                                                : line.kind === 'removed'
                                                  ? '-'
                                                  : ' '}
                                        </span>
                                        <span className="sr-only">
                                            {line.kind === 'added'
                                                ? t('approvals.lineAdded')
                                                : line.kind === 'removed'
                                                  ? t('approvals.lineRemoved')
                                                  : ''}
                                        </span>
                                        {line.text}
                                    </div>
                                ),
                            )}
                        </pre>
                        {review?.indexChange && (
                            <p className="text-small text-muted-foreground">
                                {t('approvals.indexChanged', review.indexChange)}
                            </p>
                        )}
                    </section>
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <section className="flex flex-col overflow-hidden rounded-box border border-line">
                        <h3 className="flex items-center gap-2 border-b border-line bg-surface px-3.5 py-2 text-small text-muted-foreground">
                            <Eye aria-hidden="true" className="size-4" />
                            {t('approvals.preview', { version: pendingVersion?.number ?? '' })}
                        </h3>
                        <PageFrame
                            workspaceId={workspaceId}
                            page={page}
                            pending
                            className="h-[22rem]"
                        />
                    </section>
                    <section className="rounded-box border border-line px-3.5 py-3 text-small">
                        <h3 className="font-semibold">{t('approvals.whoTitle')}</h3>
                        <p className="text-muted-foreground">{t('approvals.who')}</p>
                    </section>
                </div>
            </div>
        </section>
    );
}
