import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { TicketDetail } from '@landed/contracts';
import { Alert, AlertDescription, Button } from '@landed/design-system';
import { projectQueries } from '@landed/web-projects';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    WorkspacePath,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useTranslation } from 'react-i18next';
import { reasonText, TicketStatusBadge, ticketQueries } from '../../../entities/ticket';
import { TicketActions } from '../../../features/act-on-ticket';
import { TicketTimeline } from '../../../widgets/ticket-timeline';
import { projectTicketsPath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, relativeTime, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';
import { NodeKindIcon } from '../../../shared/ui/NodeKindIcon';

const NOT_FOUND = 404;

export interface TicketPageProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticketNumber: number;
}

/**
 * `/projects/$projectId/tickets/$ticketNumber`: the ticket's key and title, who created it,
 * when it started and what it cost, its status with "Retry" and "Stop ticket", why it is stuck
 * or stopped, then its timeline (answering what it waits on in place) and, beside it, its
 * details, its description and its pipeline with the block it is at. Read again every few
 * seconds until it is done or stopped.
 */
export function TicketPage({ workspaceId, projectId, ticketNumber }: TicketPageProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const ticket = useQuery(ticketQueries.detail(api, workspaceId, projectId, ticketNumber));
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));
    const key = ticket.data?.key;
    useDocumentTitle(key ? `${key} ${ticket.data?.title ?? ''}` : t('ticket.titleFallback'));
    usePageBreadcrumb(
        project.data && key
            ? [
                  { label: tCommon('workspaceNav.projects'), to: WorkspacePath.Projects },
                  { label: project.data.name, to: projectTicketsPath(projectId) },
                  { label: key, to: `${projectTicketsPath(projectId)}/tickets/${ticketNumber}` },
              ]
            : undefined,
    );

    if (ticket.data) return <TicketView workspaceId={workspaceId} ticket={ticket.data} />;
    if (ticket.error instanceof ApiError && ticket.error.status === NOT_FOUND) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{tCommon('notFound.heading')}</h1>
                <p className="text-muted-foreground">{t('ticket.notFound')}</p>
                <Button asChild variant="secondary">
                    <Link to={projectTicketsPath(projectId)}>{t('ticket.backToTickets')}</Link>
                </Button>
            </div>
        );
    }
    if (ticket.isError) return <LoadFailed onRetry={() => void ticket.refetch()} />;
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-16 w-96 rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />
        </div>
    );
}

function TicketView({
    workspaceId,
    ticket,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const reason = ticket.reason;
    return (
        <div className="flex flex-col gap-6">
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <p className="font-mono text-mono-sm text-muted-foreground">{ticket.key}</p>
                    <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {ticket.title}
                    </h1>
                    <p className="text-text-2">
                        {[
                            t('ticket.createdBy', { name: ticket.createdByName }),
                            t('ticket.started', {
                                when: relativeTime(ticket.createdAt, now, i18n.language),
                            }),
                            ticket.finishedAt
                                ? t('ticket.tookTotal', {
                                      duration: durationBetween(
                                          ticket.createdAt,
                                          ticket.finishedAt,
                                          now,
                                          i18n.language,
                                      ),
                                  })
                                : null,
                            ticket.costUsd > 0
                                ? t(ticket.finishedAt ? 'ticket.costTotal' : 'ticket.cost', {
                                      cost: usd(ticket.costUsd, i18n.language),
                                  })
                                : null,
                        ]
                            .filter((part) => part !== null)
                            .join(' · ')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <TicketStatusBadge status={ticket.status} waitingOn={ticket.waitingOn} />
                    <TicketActions workspaceId={workspaceId} ticket={ticket} />
                </div>
            </header>
            {reason && (ticket.status === 'stuck' || ticket.status === 'stopped') && (
                <Alert variant={ticket.status === 'stuck' ? 'err' : 'warn'}>
                    <AlertDescription className="text-body">
                        {reasonText(t, reason)}
                    </AlertDescription>
                </Alert>
            )}
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
                <section aria-labelledby="ticket-timeline" className="flex min-w-0 flex-col gap-3">
                    <h2 id="ticket-timeline" className="sr-only">
                        {t('ticket.timeline')}
                    </h2>
                    <TicketTimeline workspaceId={workspaceId} ticket={ticket} />
                </section>
                <aside className="flex flex-col gap-4" aria-label={t('ticket.about')}>
                    <Details workspaceId={workspaceId} ticket={ticket} />
                    {ticket.description !== '' && (
                        <section className="flex flex-col gap-2 rounded-card border border-line px-4.5 py-4">
                            <h2 className="text-h3">{t('ticket.description')}</h2>
                            <p className="whitespace-pre-wrap text-text-2 [overflow-wrap:anywhere]">
                                {ticket.description}
                            </p>
                        </section>
                    )}
                    <PipelineList ticket={ticket} />
                </aside>
            </div>
        </div>
    );
}

function Details({
    workspaceId,
    ticket,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const worker = workers.data?.workers.find(({ id }) => id === ticket.workerId);
    const rows: [string, ReactNode][] = [
        [t('details.worker'), worker?.name ?? t('details.noWorker')],
        [
            t('details.branch'),
            <span key="branch" className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                {ticket.branch}
            </span>,
        ],
        [t('details.pipeline'), t('details.version', { version: ticket.pipelineVersion })],
        ...ticket.loops.map((loop): [string, ReactNode] => [
            t('details.loop', { target: loop.targetTitle }),
            t('details.loopUsed', { count: loop.count, max: loop.max }),
        ]),
    ];
    return (
        <section className="flex flex-col gap-3 rounded-card border border-line px-4.5 py-4">
            <h2 className="text-h3">{t('details.heading')}</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                {rows.map(([label, value]) => (
                    <div key={label} className="contents">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="min-w-0">{value}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

/** The ticket's pipeline, block by block, the block it is at marked. */
function PipelineList({ ticket }: { readonly ticket: TicketDetail }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const visited = new Set(ticket.runs.map(({ nodeId }) => nodeId));
    return (
        <section className="flex flex-col gap-3 rounded-card border border-line px-4.5 py-4">
            <h2 className="text-h3">{t('pipeline.heading')}</h2>
            <ol className="flex flex-col gap-1">
                {ticket.nodes.map((node) => {
                    const current = node.id === ticket.currentNodeId;
                    return (
                        <li
                            key={node.id}
                            aria-current={current ? 'step' : undefined}
                            className={`flex items-center gap-2.5 rounded-ctl px-2 py-1.5 ${
                                current
                                    ? 'bg-active-bg font-medium text-foreground'
                                    : visited.has(node.id)
                                      ? 'text-text-2'
                                      : 'text-muted-foreground'
                            }`}
                        >
                            <NodeKindIcon kind={node.kind} blockKind={node.blockKind} size="sm" />
                            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                                {node.title}
                            </span>
                            {current && (
                                <span className="text-small text-muted-foreground">
                                    {t('pipeline.here')}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
