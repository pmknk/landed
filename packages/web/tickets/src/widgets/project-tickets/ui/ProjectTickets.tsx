import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    TicketPriority,
    TicketStatus,
    type TicketSummary,
    type TicketType,
} from '@landed/contracts';
import {
    Badge,
    Button,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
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
import { CornerDownRight, ListTree, Plus, Ticket } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    PRIORITY_ORDER,
    PriorityChip,
    TicketStatusBadge,
    TicketTags,
    ticketQueries,
} from '../../../entities/ticket';
import { NewTicketDialog } from '../../../features/create-ticket';
import { StartTicketButton } from '../../../features/start-ticket';
import { ticketPagePath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

/** The filters, in the order they are shown; `all` shows every ticket. */
const FILTERS = [
    'all',
    TicketStatus.enum.draft,
    TicketStatus.enum.running,
    TicketStatus.enum.waiting,
    TicketStatus.enum.stuck,
    TicketStatus.enum.done,
    TicketStatus.enum.stopped,
] as const;
type Filter = (typeof FILTERS)[number];
/** The type, label and priority selects' value for "any". */
const ANY = '__any';
/** How the list is sorted: newest first, or most urgent first (then newest). */
type Sort = 'newest' | 'priority';
const rankOf = (ticket: TicketSummary) =>
    ticket.priority === null ? PRIORITY_ORDER.length : PRIORITY_ORDER.indexOf(ticket.priority);

export interface ProjectTicketsProps {
    readonly workspaceId: string;
    readonly projectId: string;
}

/**
 * The project's Tickets: "New ticket", filters by status (Drafts first) with their counts and
 * by type and label, then the tickets, newest first — key, title (opening the ticket), type
 * and labels, the block it is at (or "Start" on a draft), its status and when it was created.
 * Read again every few seconds. Without tickets, an empty state says what one is.
 */
export function ProjectTickets({ workspaceId, projectId }: ProjectTicketsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const navigate = useNavigate();
    const headingId = useId();
    const [filter, setFilter] = useState<Filter>('all');
    const [type, setType] = useState<string>(ANY);
    const [label, setLabel] = useState<string>(ANY);
    const [priority, setPriority] = useState<string>(ANY);
    const [sort, setSort] = useState<Sort>('newest');
    const typeId = useId();
    const labelId = useId();
    const priorityId = useId();
    const sortId = useId();
    const [creating, setCreating] = useState(false);
    const tickets = useQuery(ticketQueries.list(api, workspaceId, projectId));
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));

    const all = tickets.data?.tickets ?? [];
    const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    // The type and label filters narrow the list; the status counts are of what they leave.
    const list = all.filter(
        (ticket) =>
            (type === ANY || (ticket.type !== null && sameText(ticket.type, type))) &&
            (label === ANY || ticket.labels.some((one) => sameText(one, label))) &&
            (priority === ANY || ticket.priority === priority),
    );
    const filtered = filter === 'all' ? list : list.filter(({ status }) => status === filter);
    const shown =
        sort === 'priority'
            ? [...filtered].sort((a, b) => rankOf(a) - rankOf(b) || b.number - a.number)
            : filtered;
    const countOf = (value: Filter) =>
        value === 'all' ? list.length : list.filter(({ status }) => status === value).length;
    const types = project.data?.ticketTypes ?? [];
    const labels = [
        ...new Map(
            all.flatMap(({ labels: own }) => own).map((one) => [one.toLowerCase(), one]),
        ).values(),
    ].sort((a, b) => a.localeCompare(b));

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
            {tickets.data && all.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                        legend={t('list.filter')}
                        legendHidden
                        options={FILTERS.map((value) => ({
                            value,
                            label: t(`list.filters.${value}`),
                            count: countOf(value),
                        }))}
                        value={filter}
                        onValueChange={(value) => setFilter(value as Filter)}
                    />
                    <div className="flex items-center gap-2">
                        <label htmlFor={typeId} className="text-small text-muted-foreground">
                            {t('list.type')}
                        </label>
                        <Select value={type} onValueChange={setType}>
                            <SelectTrigger id={typeId} inputSize="sm" className="w-36">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ANY}>{t('list.anyType')}</SelectItem>
                                {types.map((one) => (
                                    <SelectItem key={one.name} value={one.name}>
                                        {one.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex items-center gap-2">
                        <label htmlFor={labelId} className="text-small text-muted-foreground">
                            {t('list.label')}
                        </label>
                        <Select value={label} onValueChange={setLabel}>
                            <SelectTrigger id={labelId} inputSize="sm" className="w-36">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ANY}>{t('list.anyLabel')}</SelectItem>
                                {labels.map((one) => (
                                    <SelectItem key={one} value={one}>
                                        {one}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex items-center gap-2">
                        <label htmlFor={priorityId} className="text-small text-muted-foreground">
                            {t('list.priority')}
                        </label>
                        <Select value={priority} onValueChange={setPriority}>
                            <SelectTrigger id={priorityId} inputSize="sm" className="w-36">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ANY}>{t('list.anyPriority')}</SelectItem>
                                {TicketPriority.options.map((one) => (
                                    <SelectItem key={one} value={one}>
                                        {t(`priority.${one}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex items-center gap-2">
                        <label htmlFor={sortId} className="text-small text-muted-foreground">
                            {t('list.sort')}
                        </label>
                        <Select value={sort} onValueChange={(value) => setSort(value as Sort)}>
                            <SelectTrigger id={sortId} inputSize="sm" className="w-36">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="newest">{t('list.sortNewest')}</SelectItem>
                                <SelectItem value="priority">{t('list.sortPriority')}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            )}
            {tickets.data ? (
                all.length === 0 ? (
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
                    <TicketTable workspaceId={workspaceId} tickets={shown} types={types} />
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

function TicketTable({
    workspaceId,
    tickets,
    types,
}: {
    readonly workspaceId: string;
    readonly tickets: readonly TicketSummary[];
    readonly types: readonly TicketType[];
}) {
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
                    <TableHead>{t('list.created')}</TableHead>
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
                                {ticket.parentKey !== null && (
                                    <span className="inline-flex shrink-0 items-center gap-1 self-center text-small text-muted-foreground">
                                        <CornerDownRight aria-hidden="true" className="size-3.5" />
                                        <span className="sr-only">
                                            {t('list.subTicketOf', { key: ticket.parentKey })}
                                        </span>
                                        <span aria-hidden="true" className="font-mono text-mono-sm">
                                            {ticket.parentKey}
                                        </span>
                                    </span>
                                )}
                                {ticket.subTicketCount > 0 && (
                                    <span className="inline-flex shrink-0 items-center gap-1 self-center rounded-full border border-line px-1.5 text-small text-text-2">
                                        <ListTree aria-hidden="true" className="size-3.5" />
                                        <span className="sr-only">
                                            {t('list.subTickets', {
                                                done: ticket.subTicketsDone,
                                                count: ticket.subTicketCount,
                                            })}
                                        </span>
                                        <span aria-hidden="true">
                                            {ticket.subTicketsDone}/{ticket.subTicketCount}
                                        </span>
                                    </span>
                                )}
                                {ticket.runNumber > 1 && (
                                    <span className="shrink-0 text-small text-muted-foreground">
                                        {t('list.run', { number: ticket.runNumber })}
                                    </span>
                                )}
                            </span>
                            {(ticket.type !== null ||
                                ticket.labels.length > 0 ||
                                ticket.priority !== null) && (
                                <span className="mt-1 flex flex-wrap items-center gap-1">
                                    <PriorityChip priority={ticket.priority} />
                                    <TicketTags
                                        type={ticket.type}
                                        labels={ticket.labels}
                                        types={types}
                                    />
                                </span>
                            )}
                        </TableCell>
                        <TableCell label={t('list.at')}>
                            {ticket.status === 'draft' ? (
                                <StartTicketButton
                                    workspaceId={workspaceId}
                                    projectId={ticket.projectId}
                                    number={ticket.number}
                                    ticketKey={ticket.key}
                                    size="sm"
                                    variant="secondary"
                                    named
                                />
                            ) : (
                                (ticket.currentNodeTitle ?? (
                                    <span className="text-muted-foreground">—</span>
                                ))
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
