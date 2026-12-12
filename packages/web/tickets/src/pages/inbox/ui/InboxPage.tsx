import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { InboxItem, InboxItemType, Project, TicketSummary } from '@landed/contracts';
import { Button, SegmentedControl } from '@landed/design-system';
import { memoryQueries } from '@landed/web-library';
import { projectQueries } from '@landed/web-projects';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    TranslatedMarkdown,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
    useProvidePageContext,
    WorkspacePath,
} from '@landed/web-shell';
import { Bot, CircleAlert, Inbox, MessageSquare, Plus, RotateCcw, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { inboxQueries, isTaskReview, itemKindText, itemTitle } from '../../../entities/inbox';
import { TicketStatusBadge, reasonText } from '../../../entities/ticket';
import { AnswerQuestion } from '../../../features/answer-question';
import { NewTaskDialog } from '../../../features/create-task';
import { ResolveStuck } from '../../../features/resolve-stuck';
import { ticketPagePath } from '../../../shared/config/ticket-paths';
import { InboxMemory } from './InboxMemory';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

const FILTERS = ['all', 'question', 'stuck', 'approvals', 'memory'] as const;
type Filter = (typeof FILTERS)[number];

export interface InboxPageProps {
    readonly workspaceId: string;
    /** The item shown beside the list, from `?item=`. */
    readonly itemId?: string;
    /** Shows another item (or none), e.g. by changing `?item=`. */
    readonly onSelect: (itemId: string | undefined) => void;
    /**
     * Another domain's approvals (ADR 0017), e.g. web-pages' pages waiting for an Owner or an
     * Admin: a tab with their count; without it there is no Approvals tab.
     */
    readonly approvals?: { readonly count: number | undefined; readonly panel: ReactNode };
}

/**
 * `/inbox`: what waits on a person in the workspace — questions (from a person block or an
 * agent) and stuck tickets — newest first, filtered by All, Questions or Stuck with their
 * counts. Each item names its project and ticket; the one picked shows beside the list with
 * its answer form or its "What now?". Anyone in the workspace may answer; who did is kept.
 */
export function InboxPage({ workspaceId, itemId, onSelect, approvals }: InboxPageProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const headingId = useId();
    const [filter, setFilter] = useState<Filter>('all');
    const [newTask, setNewTask] = useState(false);
    const type: InboxItemType | undefined =
        filter === 'all' || filter === 'memory' || filter === 'approvals' ? undefined : filter;
    const memories = useQuery(memoryQueries.list(api, workspaceId));
    const drafts = (memories.data?.memories ?? [])
        .filter((memory) => memory.status === 'draft')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const onApprovals = filter === 'approvals';
    // Memory and Approvals take the page's width; the other tabs show an item beside the list.
    const onMemory = filter === 'memory' || onApprovals;
    const list = useQuery(inboxQueries.list(api, workspaceId, type));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    useDocumentTitle(t('inbox.title.page'));
    usePageBreadcrumb([{ label: tCommon('workspaceNav.inbox'), to: WorkspacePath.Inbox }]);

    const items = list.data?.items ?? [];
    const selectedId = itemId ?? items[0]?.id;
    const projectOf = (id: string) => projects.data?.projects.find((project) => project.id === id);

    return (
        <div
            className={`grid min-h-[32rem] items-start gap-6 ${onMemory ? '' : 'lg:grid-cols-[minmax(19rem,25rem)_minmax(0,1fr)]'}`}
        >
            <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 id={headingId} className="text-h1">
                        {t('inbox.heading')}
                    </h1>
                    <Button type="button" variant="secondary" onClick={() => setNewTask(true)}>
                        <Plus aria-hidden="true" />
                        {t('newTask.open')}
                    </Button>
                </div>
                <NewTaskDialog
                    workspaceId={workspaceId}
                    open={newTask}
                    onOpenChange={setNewTask}
                    onCreated={() => undefined}
                />
                <SegmentedControl
                    legend={t('inbox.filter')}
                    legendHidden
                    className="self-start"
                    options={FILTERS.filter((value) => value !== 'approvals' || approvals).map(
                        (value) => ({
                            value,
                            label: t(`inbox.filters.${value}`),
                            count:
                                value === 'memory'
                                    ? memories.data && drafts.length
                                    : value === 'approvals'
                                      ? approvals?.count
                                      : value === 'all' && list.data
                                        ? list.data.counts.all + (approvals?.count ?? 0)
                                        : list.data?.counts[value],
                        }),
                    )}
                    value={filter}
                    onValueChange={(value) => setFilter(value as Filter)}
                />
                {filter === 'all' && (approvals?.count ?? 0) > 0 && (
                    <button
                        type="button"
                        onClick={() => setFilter('approvals')}
                        className="flex items-center justify-between gap-3 rounded-box border border-line bg-warn-bg px-4 py-3 text-start text-warn-text hover:border-line-3"
                    >
                        <span className="font-medium">
                            {t('inbox.approvalsWaiting', { count: approvals?.count ?? 0 })}
                        </span>
                        <span className="text-small">{t('inbox.openApprovals')}</span>
                    </button>
                )}
                {onApprovals ? (
                    approvals?.panel
                ) : onMemory ? (
                    <InboxMemory workspaceId={workspaceId} drafts={drafts} />
                ) : list.data ? (
                    items.length === 0 ? (
                        filter === 'all' && (approvals?.count ?? 0) > 0 ? null : (
                            <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-12 text-center">
                                <Inbox
                                    aria-hidden="true"
                                    className="size-6 text-muted-foreground"
                                />
                                <p className="text-h3">{t('inbox.empty')}</p>
                                <p className="max-w-80 text-muted-foreground">
                                    {t('inbox.emptyText')}
                                </p>
                            </div>
                        )
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {items.map((item) => (
                                <ItemRow
                                    key={item.id}
                                    item={item}
                                    project={projectOf(item.projectId)}
                                    selected={item.id === selectedId}
                                    onSelect={() => onSelect(item.id)}
                                />
                            ))}
                        </ul>
                    )
                ) : list.isError ? (
                    <LoadFailed onRetry={() => void list.refetch()} />
                ) : (
                    <div aria-busy="true" className="flex flex-col gap-2">
                        <p className="sr-only">{tCommon('pending')}</p>
                        <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
                        <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
                    </div>
                )}
                {!onMemory && (list.data?.tasks.length ?? 0) > 0 && (
                    <TaskList tasks={list.data?.tasks ?? []} project={projectOf} />
                )}
            </section>
            {!onMemory && selectedId !== undefined && (
                <ItemDetail
                    key={selectedId}
                    workspaceId={workspaceId}
                    itemId={selectedId}
                    listed={items.find(({ id }) => id === selectedId)}
                    project={(id) => projectOf(id)}
                />
            )}
        </div>
    );
}

/** The workspace's tasks that are not over, or ended in the last day, with their status. */
function TaskList({
    tasks,
    project,
}: {
    readonly tasks: readonly TicketSummary[];
    readonly project: (id: string) => Project | undefined;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2 pt-2">
            <h2 id={headingId} className="text-h3">
                {t('inbox.tasks')}
            </h2>
            <ul className="flex flex-col gap-1">
                {tasks.map((task) => (
                    <li key={task.id}>
                        <Link
                            to={ticketPagePath(task.projectId, task.number)}
                            className="flex gap-3 rounded-box px-3 py-2.5 no-underline hover:bg-muted-bg focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent"
                        >
                            <span
                                aria-hidden="true"
                                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-info-bg text-info-text"
                            >
                                <Bot className="size-4" strokeWidth={1.9} />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="flex items-baseline justify-between gap-3">
                                    <span className="line-clamp-2 min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">
                                        {task.title}
                                    </span>
                                    <TicketStatusBadge
                                        status={task.status}
                                        waitingOn={task.waitingOn}
                                    />
                                </span>
                                <span className="text-small text-text-2">
                                    {[
                                        task.agentName,
                                        project(task.projectId)?.name,
                                        task.key,
                                        relativeTime(task.createdAt, now, i18n.language),
                                    ]
                                        .filter((part) => part !== null && part !== undefined)
                                        .join(' · ')}
                                </span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}

const KIND_LOOK: Record<
    string,
    { readonly icon: LucideIcon; readonly tile: string; readonly text: string }
> = {
    question: { icon: MessageSquare, tile: 'bg-warn-bg text-warn-text', text: 'text-warn-text' },
    person: { icon: UserRound, tile: 'bg-warn-bg text-warn-text', text: 'text-warn-text' },
    loopLimit: { icon: RotateCcw, tile: 'bg-err-bg text-err-text', text: 'text-err-text' },
    stuck: { icon: CircleAlert, tile: 'bg-err-bg text-err-text', text: 'text-err-text' },
};

function lookOf(item: InboxItem) {
    if (item.type === 'question') return KIND_LOOK[item.source === 'agent' ? 'question' : 'person'];
    return KIND_LOOK[item.reason?.code === 'loopLimit' ? 'loopLimit' : 'stuck'];
}

function ItemRow({
    item,
    project,
    selected,
    onSelect,
}: {
    readonly item: InboxItem;
    readonly project: Project | undefined;
    readonly selected: boolean;
    readonly onSelect: () => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const look = lookOf(item) ?? KIND_LOOK['stuck'];
    const Icon = look?.icon ?? CircleAlert;
    const context = [item.agentName ?? item.nodeTitle, project?.name, item.ticketKey]
        .filter((part) => part !== undefined && part !== null)
        .join(' · ');
    return (
        <li>
            <button
                type="button"
                aria-current={selected ? 'true' : undefined}
                onClick={onSelect}
                className={`flex w-full gap-3 rounded-box border-l-2 px-3 py-3 text-left transition-colors hover:bg-muted-bg focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent ${
                    selected ? 'border-indicator bg-active-bg' : 'border-transparent'
                }`}
            >
                <span
                    aria-hidden="true"
                    className={`flex size-9 shrink-0 items-center justify-center rounded-full ${look?.tile ?? ''}`}
                >
                    <Icon className="size-4" strokeWidth={1.9} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">
                            {itemTitle(t, item)}
                        </span>
                        <time
                            dateTime={item.createdAt}
                            className="shrink-0 text-small text-muted-foreground"
                        >
                            {relativeTime(item.createdAt, now, i18n.language)}
                        </time>
                    </span>
                    <span className="text-small text-text-2">
                        <span className={`font-medium ${look?.text ?? ''}`}>
                            {itemKindText(t, item)}
                        </span>{' '}
                        {context}
                    </span>
                </span>
            </button>
        </li>
    );
}

function ItemDetail({
    workspaceId,
    itemId,
    listed,
    project,
}: {
    readonly workspaceId: string;
    readonly itemId: string;
    readonly listed: InboxItem | undefined;
    readonly project: (id: string) => Project | undefined;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const now = useNow();
    const detail = useQuery({ ...inboxQueries.detail(api, workspaceId, itemId), enabled: !listed });
    const item = listed ?? detail.data;
    // What "Ask AI" attaches to a message asked about the selected item.
    useProvidePageContext(
        item
            ? { kind: 'inboxItem', id: item.id, title: `${item.ticketKey} ${item.ticketTitle}` }
            : null,
    );
    if (!item) {
        return detail.isError ? <LoadFailed onRetry={() => void detail.refetch()} /> : null;
    }
    const look = lookOf(item);
    const projectName = project(item.projectId)?.name;
    return (
        <section
            aria-labelledby={`item-${item.id}`}
            className="flex min-w-0 flex-col gap-5 rounded-panel border border-line px-6 py-5 lg:min-h-[28rem]"
        >
            <header className="flex flex-col gap-2">
                <p className={`text-small font-medium ${look?.text ?? ''}`}>
                    {itemKindText(t, item)}
                </p>
                <h2
                    id={`item-${item.id}`}
                    className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                >
                    {itemTitle(t, item)}
                </h2>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-text-2">
                    <Link
                        to={ticketPagePath(item.projectId, item.ticketNumber)}
                        className="text-link"
                    >
                        {item.ticketKey} {item.ticketTitle}
                    </Link>
                    {projectName && <span aria-hidden="true">·</span>}
                    {projectName && <span>{projectName}</span>}
                    <span aria-hidden="true">·</span>
                    <span>{t('inbox.atBlock', { node: item.nodeTitle })}</span>
                    <span aria-hidden="true">·</span>
                    <span>{relativeTime(item.createdAt, now, i18n.language)}</span>
                </p>
            </header>
            {item.state !== 'open' ? (
                <div className="flex flex-col gap-3">
                    {item.question && (
                        <TranslatedMarkdown className="rounded-box border border-line px-4 py-3">
                            {item.question}
                        </TranslatedMarkdown>
                    )}
                    {item.resolution?.text && (
                        <div className="flex flex-col gap-1.5">
                            <p className="text-text-2">{t('inbox.answer')}</p>
                            <TranslatedMarkdown className="rounded-box bg-surface px-4 py-3">
                                {item.resolution.text}
                            </TranslatedMarkdown>
                        </div>
                    )}
                    <p className="rounded-box bg-muted-bg px-4 py-3 text-text-2">
                        {item.resolvedByName
                            ? t('inbox.resolvedBy', { name: item.resolvedByName })
                            : t('inbox.closed')}
                    </p>
                </div>
            ) : item.type === 'question' ? (
                <>
                    {item.question && (
                        <div className="flex flex-col gap-2">
                            <p className="text-text-2">
                                {isTaskReview(item)
                                    ? t('question.taskResult')
                                    : item.source === 'agent'
                                      ? t('question.agentAsks', {
                                            agent: item.agentName ?? item.nodeTitle,
                                        })
                                      : item.who
                                        ? t('question.forWho', { who: item.who })
                                        : t('question.asks')}
                            </p>
                            <TranslatedMarkdown className="rounded-box border border-warn-line bg-warn-bg/50 px-4 py-3">
                                {item.question}
                            </TranslatedMarkdown>
                        </div>
                    )}
                    <AnswerQuestion workspaceId={workspaceId} item={item} />
                </>
            ) : (
                <>
                    {item.reason && (
                        <p className="text-body-lg text-foreground">{reasonText(t, item.reason)}</p>
                    )}
                    <ResolveStuck workspaceId={workspaceId} item={item} />
                </>
            )}
        </section>
    );
}
