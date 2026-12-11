import { workerPlatformOf, type TicketDetail } from '@landed/contracts';
import { CopyButton } from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { WorkerStatusBadge, workerQueries } from '@landed/web-workers';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ticketWorktreeQueries } from '../../../entities/ticket';
import { OpenOnMachineMenu } from '../../../features/open-folder';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { displayPath } from '../../../shared/lib/display-path';
import { relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

export interface TicketWorktreeCardProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}

/**
 * "Where the work lives": the worker (machine) that holds the ticket's folder, with its status
 * ("Offline" when it is not connected: the folder is shown as last reported), the folder, and
 * for each repository its worktree's path (with `~` for the worker's home, and a copy button)
 * and branch; "Open on the machine" opens one in an app on that computer. Once the folder was
 * removed it says so: the branch is kept and "Start again" makes it again.
 */
export function TicketWorktreeCard({ workspaceId, ticket }: TicketWorktreeCardProps) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const now = useNow();
    const headingId = useId();
    const answer = useQuery(
        ticketWorktreeQueries.detail(api, workspaceId, ticket.projectId, ticket.number),
    );
    const workers = useQuery(workerQueries.list(api, workspaceId));
    if (ticket.status === 'draft' || answer.data === undefined) return null;
    const worktree = answer.data.worktree;
    const worker = workers.data?.workers.find(({ id }) => id === worktree?.workerId);
    const workerName = worker?.name ?? t('worktree.unknownWorker');
    const online = worker?.status === 'online';
    const removed = worktree?.removedAt ?? null;

    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-card border border-line px-4.5 py-4"
        >
            <h2 id={headingId} className="text-h3">
                {t('worktree.heading')}
            </h2>
            {worktree === null ? (
                <p className="text-muted-foreground">{t('worktree.notYet')}</p>
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{workerName}</span>
                        {worker && <WorkerStatusBadge status={worker.status} />}
                    </div>
                    {worker && !online && removed === null && (
                        <p className="text-small text-muted-foreground">
                            {t('worktree.workerOffline')}
                        </p>
                    )}
                    {removed !== null ? (
                        <p className="text-text-2">
                            {t('worktree.removed', {
                                when: relativeTime(removed, now, i18n.language),
                                branch: ticket.branch,
                            })}
                        </p>
                    ) : (
                        <>
                            {worktree.removing && (
                                <p className="text-text-2" role="status">
                                    {t('worktree.removing')}
                                </p>
                            )}
                            <PathRow
                                label={t('worktree.folder')}
                                path={worktree.ticketDir}
                                home={worktree.home}
                                copyName={t('worktree.copyFolder')}
                            />
                            {worktree.repos.length > 0 && (
                                <ul className="flex flex-col divide-y divide-line">
                                    {worktree.repos.map((repo) => (
                                        <li
                                            key={repo.key}
                                            className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
                                        >
                                            <span className="font-mono font-semibold">
                                                {repo.key}
                                            </span>
                                            <PathRow
                                                path={repo.path}
                                                home={worktree.home}
                                                copyName={t('worktree.copyRepo', {
                                                    key: repo.key,
                                                })}
                                            />
                                            <span className="font-mono text-mono-sm text-text-2 [overflow-wrap:anywhere]">
                                                <span className="sr-only">
                                                    {t('worktree.branch')}{' '}
                                                </span>
                                                {repo.branch}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                                <OpenOnMachineMenu
                                    workspaceId={workspaceId}
                                    projectId={ticket.projectId}
                                    number={ticket.number}
                                    targets={
                                        worktree.repos.length > 0
                                            ? worktree.repos.map(({ key }) => ({
                                                  repoKey: key,
                                                  label: key,
                                              }))
                                            : [{ repoKey: null, label: t('worktree.folder') }]
                                    }
                                    workerName={workerName}
                                    platform={workerPlatformOf(worker?.host ?? null)}
                                    disabled={!online || worktree.removing}
                                />
                                {!online && (
                                    <span className="text-small text-muted-foreground">
                                        {t('worktree.open.offline')}
                                    </span>
                                )}
                            </div>
                        </>
                    )}
                </>
            )}
        </section>
    );
}

/** A path on the worker, `~` for its home, with a copy button that copies the full path. */
function PathRow({
    label,
    path,
    home,
    copyName,
}: {
    readonly label?: string;
    readonly path: string;
    readonly home: string;
    readonly copyName: string;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <div className="flex min-w-0 items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-col pt-1">
                {label && <span className="text-small text-muted-foreground">{label}</span>}
                <code
                    className="font-mono text-mono-sm text-text-2 [overflow-wrap:anywhere]"
                    title={path}
                >
                    {displayPath(path, home)}
                </code>
            </div>
            <CopyButton
                text={path}
                label={t('repositories.copy')}
                copiedLabel={t('repositories.copied')}
                failedLabel={t('repositories.copyFailed')}
                aria-label={copyName}
            />
        </div>
    );
}
