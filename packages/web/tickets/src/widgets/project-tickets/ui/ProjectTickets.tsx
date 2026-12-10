import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { TicketStatus, type TicketSummary } from '@landed/contracts';
import {
    Badge,
    Button,
    SegmentedControl,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { projectQueries } from '@landed/web-projects';
import { COMMON_NAMESPACE, LoadFailed, useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { Plus, Ticket } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TicketStatusBadge, ticketQueries } from '../../../entities/ticket';
import { NewTicketDialog } from '../../../features/create-ticket';
import { ticketPagePath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

/** The filters, in the order they are shown; `all` shows every ticket. */
const FILTERS = ['all', ...TicketStatus.options] as const;
type Filter = (typeof FILTERS)[number];

export interface ProjectTicketsProps {
    readonly workspaceId: string;
    readonly projectId: string;
}

/**
 * The project's Tickets: "New ticket", filters by status with their counts, then the tickets,
 * newest first — key and title (opening the ticket), the block it is at, its status and when
 * it started. Read again every few seconds. Without tickets, an empty state says what one is.
 */
export function ProjectTickets({ workspaceId, projectId }: ProjectTicketsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const headingId = useId();
    const [filter, setFilter] = useState<Filter>('all');
    const [creating, setCreating] = useState(false);
    const tickets = useQuery(ticketQueries.list(api, workspaceId, projectId));
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const worker = workers.data?.workers.find(({ id }) => id === project.data?.workerId);

    const list = tickets.data?.tickets ?? [];
    const shown = filter === 'all' ? list : list.filter(({ status }) => status === filter);
    const countOf = (value: Filter) =>
        value === 'all' ? list.length : list.filter(({ status }) => status === value).length;

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={headingId} className="text-h2">
                    {t('list.heading')}
                </h2>
                <Button type="button" onClick={() => setCreating(true)} disabled={!project.data}>
                    <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                    {t('list.new')}
                </Button>
            </div>
            {tickets.data && list.length > 0 && (
                <SegmentedControl
                    legend={t('list.filter')}
                    legendHidden
                    className="self-start"
                    options={FILTERS.map((value) => ({
                        value,
                        label: t(`list.filters.${value}`),
                        count: countOf(value),
                    }))}
                    value={filter}
                    onValueChange={(value) => setFilter(value as Filter)}
                />
            )}
            {tickets.data ? (
                list.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                        <span
                            aria-hidden="true"
                            className="flex size-11 items-center justify-center rounded-[10px] border border-dashed border-line-3 bg-surface text-muted-foreground"
                        >
                            <Ticket className="size-5" strokeWidth={1.8} />
                        </span>
                        <p className="text-h3">{t('list.empty')}</p>
                        <p className="max-w-110 text-muted-foreground">{t('list.emptyText')}</p>
                    </div>
                ) : shown.length === 0 ? (
                    <p className="rounded-panel border border-dashed border-line-3 px-6 py-8 text-center text-muted-foreground">
                        {t('list.noneWithStatus')}
                    </p>
                ) : (
                    <TicketTable tickets={shown} />
                )
            ) : tickets.isError ? (
                <LoadFailed onRetry={() => void tickets.refetch()} />
            ) : (
                <div aria-busy="true" className="flex flex-col gap-2">
                    <p className="sr-only">{tCommon('pending')}</p>
                    <span aria-hidden="true" className="m-skel h-48 w-full rounded-panel" />
                </div>
            )}
            {project.data && (
                <NewTicketDialog
                    workspaceId={workspaceId}
                    project={project.data}
                    workerName={worker?.name ?? null}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(ticket) =>
                        void navigate({ to: ticketPagePath(ticket.projectId, ticket.number) })
                    }
                />
            )}
        </section>
    );
}

function TicketTable({ tickets }: { readonly tickets: readonly TicketSummary[] }) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    return (
        <Table>
            <TableCaption hidden>{t('list.caption')}</TableCaption>
            <TableHeader>
                <TableRow>
                    <TableHead className="w-[46%]">{t('list.ticket')}</TableHead>
                    <TableHead>{t('list.at')}</TableHead>
                    <TableHead>{t('list.status')}</TableHead>
                    <TableHead>{t('list.started')}</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {tickets.map((ticket) => (
                    <TableRow key={ticket.id}>
                        <TableCell>
                            <span className="flex min-w-0 items-baseline gap-3">
                                <span
                                    aria-hidden="true"
                                    className="shrink-0 font-mono text-mono-sm text-muted-foreground"
                                >
                                    {ticket.key}
                                </span>
                                <TableRowLink asChild>
                                    <Link to={ticketPagePath(ticket.projectId, ticket.number)}>
                                        <span className="sr-only">{ticket.key} </span>
                                        {ticket.title}
                                    </Link>
                                </TableRowLink>
                                {ticket.kind === 'task' && (
                                    <Badge className="shrink-0">{t('list.task')}</Badge>
                                )}
                            </span>
                        </TableCell>
                        <TableCell label={t('list.at')}>
                            {ticket.currentNodeTitle ?? (
                                <span className="text-muted-foreground">—</span>
                            )}
                        </TableCell>
                        <TableCell label={t('list.status')}>
                            <TicketStatusBadge
                                status={ticket.status}
                                waitingOn={ticket.waitingOn}
                            />
                        </TableCell>
                        <TableCell label={t('list.started')}>
                            <time dateTime={ticket.createdAt} className="text-text-2">
                                {relativeTime(ticket.createdAt, now, i18n.language)}
                            </time>
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
