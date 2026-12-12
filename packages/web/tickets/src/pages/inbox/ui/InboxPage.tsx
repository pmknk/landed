import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { InboxItem, InboxItemType, Project, TicketSummary } from '@landed/contracts';
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@landed/design-system';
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
import {
    Bot,
    CircleAlert,
    Inbox,
    MessageSquare,
    MousePointerClick,
    Plus,
    RotateCcw,
    ShieldCheck,
    UserRound,
} from 'lucide-react';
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
 * agent) and stuck tickets — newest first, filtered by All, Questions or Stuck (tabs with their
 * counts), plus Approvals and Memory, which take the page's width. The page header holds the
 * title, what lands here and "New task". Each item names its project and ticket; the one picked
 * (`?item=`) shows beside the list with its answer form or its "What now?", and until one is
 * picked the pane says so. With nothing at all, one calm empty state takes the page. Anyone in
 * the workspace may answer; who did is kept.
 */
export function InboxPage({ workspaceId, itemId, onSelect, approvals }: InboxPageProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const [filter, setFilter] = useState<Filter>('all');
    const [newTask, setNewTask] = useState(false);
    const type: InboxItemType | undefined =
        filter === 'all' || filter === 'memory' || filter === 'approvals' ? undefined : filter;
    const memories = useQuery(memoryQueries.list(api, workspaceId));
    const drafts = (memories.data?.memories ?? [])
        .filter((memory) => memory.status === 'draft')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const list = useQuery(inboxQueries.list(api, workspaceId, type));
    const projects = useQuery(projectQueries.list(api, workspaceId));
    useDocumentTitle(t('inbox.title.page'));
    usePageBreadcrumb([{ label: tCommon('workspaceNav.inbox'), to: WorkspacePath.Inbox }]);

    const items = list.data?.items ?? [];
    const tasks = list.data?.tasks ?? [];
    const approvalCount = approvals?.count ?? 0;
    const projectOf = (id: string) => projects.data?.projects.find((project) => project.id === id);
    const countOf = (value: Filter): number | undefined =>
        value === 'memory'
            ? memories.data && drafts.length
            : value === 'approvals'
              ? approvals?.count
              : value === 'all'
                ? list.data && list.data.counts.all + approvalCount
                : list.data?.counts[value];

    let body: ReactNode;
    if (filter === 'approvals') {
        body =
            approvals?.count === 0 ? (
                <EmptyState
                    icon={ShieldCheck}
                    heading={t('inbox.emptyTab.approvals.heading')}
                    text={t('inbox.emptyTab.approvals.text')}
                />
            ) : (
                approvals?.panel
            );
    } else if (filter === 'memory') {
        body = <InboxMemory workspaceId={workspaceId} drafts={drafts} />;
    } else if (list.isError && !list.data) {
        body = <LoadFailed onRetry={() => void list.refetch()} />;
    } else if (list.data && items.length === 0 && tasks.length === 0) {
        // Approvals waiting are named by the banner above, so "nothing waits" would be wrong.
        body =
            filter === 'all' && approvalCount > 0 ? null : filter === 'all' ? (
                <EmptyState icon={Inbox} heading={t('inbox.empty')} text={t('inbox.emptyText')} />
            ) : (
                <EmptyState
                    icon={filter === 'question' ? MessageSquare : CircleAlert}
                    heading={t(`inbox.emptyTab.${filter}.heading`)}
                    text={t(`inbox.emptyTab.${filter}.text`)}
                />
            );
    } else {
        body = (
            <div className="grid gap-6 lg:grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-4">
                    {list.data ? (
                        items.length === 0 ? (
                            <p className="rounded-box bg-surface px-4 py-3 text-small text-muted-foreground">
                                {t('inbox.noItems')}
                            </p>
                        ) : (
                            <ul className="flex flex-col gap-1">
                                {items.map((item) => (
                                    <ItemRow
                                        key={item.id}
                                        item={item}
                                        project={projectOf(item.projectId)}
                                        selected={item.id === itemId}
                                        onSelect={() => onSelect(item.id)}
                                    />
                                ))}
                            </ul>
                        )
                    ) : (
                        <div aria-busy="true" className="flex flex-col gap-2">
                            <p className="sr-only">{tCommon('pending')}</p>
                            <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
                            <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
                            <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
                        </div>
                    )}
                    {tasks.length > 0 && <TaskList tasks={tasks} project={projectOf} />}
                </div>
                {itemId !== undefined ? (
                    <ItemDetail
                        key={itemId}
                        workspaceId={workspaceId}
                        itemId={itemId}
                        listed={items.find(({ id }) => id === itemId)}
                        project={(id) => projectOf(id)}
                    />
                ) : (
                    list.data && (
                        <div className="hidden min-h-[28rem] flex-col items-center justify-center gap-3 rounded-panel border border-line bg-surface px-8 py-12 text-center lg:flex">
                            <span
                                aria-hidden="true"
                                className="flex size-11 items-center justify-center rounded-full border border-line bg-background text-muted-foreground"
                            >
                                <MousePointerClick className="size-5" strokeWidth={1.8} />
                            </span>
                            <p className="text-h2">{t('inbox.pick.heading')}</p>
                            <p className="max-w-80 text-small text-muted-foreground">
                                {t('inbox.pick.text')}
                            </p>
                        </div>
                    )
                )}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('inbox.heading')}</h1>
                    <p className="text-muted-foreground">{t('inbox.intro')}</p>
                </div>
                <Button type="button" className="shrink-0" onClick={() => setNewTask(true)}>
                    <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                    {t('newTask.open')}
                </Button>
            </div>
            <NewTaskDialog
                workspaceId={workspaceId}
                open={newTask}
                onOpenChange={setNewTask}
                onCreated={() => undefined}
            />
            <Tabs
                value={filter}
                onValueChange={(value) => setFilter(value as Filter)}
                className="gap-5"
            >
                <TabsList aria-label={t('inbox.filter')}>
                    {FILTERS.filter((value) => value !== 'approvals' || approvals).map((value) => (
                        <TabsTrigger key={value} value={value} className="group">
                            {t(`inbox.filters.${value}`)}
                            <TabCount count={countOf(value)} always={value === 'all'} />
                        </TabsTrigger>
                    ))}
                </TabsList>
                {filter === 'all' && approvalCount > 0 && (
                    <button
                        type="button"
                        onClick={() => setFilter('approvals')}
                        className="flex items-center justify-between gap-3 rounded-box border border-warn-line bg-warn-bg px-4 py-3 text-start text-warn-text hover:border-warn focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent"
                    >
                        <span className="flex items-center gap-2.5 font-medium">
                            <ShieldCheck aria-hidden="true" className="size-4" />
                            {t('inbox.approvalsWaiting', { count: approvalCount })}
                        </span>
                        <span className="text-small">{t('inbox.openApprovals')}</span>
                    </button>
                )}
                {FILTERS.map((value) => (
                    <TabsContent key={value} value={value} className="gap-0">
                        {value === filter && body}
                    </TabsContent>
                ))}
            </Tabs>
        </div>
    );
}

/**
 * A tab's count as a small pill, read with the tab's name ("Stuck 2"). Zero is muted, and
 * hidden unless `always`; nothing while the count is loading.
 */
function TabCount({
    count,
    always,
}: {
    readonly count: number | undefined;
    readonly always: boolean;
}) {
    if (count === undefined || (count === 0 && !always)) return null;
    return (
        <span
            className={`min-w-5 rounded-full px-1.5 py-px text-center font-mono text-mono-sm ${
                count === 0
                    ? 'text-muted-foreground'
                    : 'bg-muted-bg text-text-2 group-data-[state=active]:bg-active-bg group-data-[state=active]:text-foreground'
            }`}
        >
            {count}
        </span>
    );
}

/** A calm, centred empty state that takes the page's width: an icon, a heading, one line. */
function EmptyState({
    icon: Icon,
    heading,
    text,
}: {
    readonly icon: LucideIcon;
    readonly heading: string;
    readonly text: string;
}) {
    return (
        <div className="flex min-h-[22rem] flex-col items-center justify-center gap-2 rounded-panel bg-surface px-6 py-16 text-center">
            <span
                aria-hidden="true"
                className="mb-2 flex size-12 items-center justify-center rounded-full border border-line bg-background text-muted-foreground"
            >
                <Icon className="size-5" strokeWidth={1.8} />
            </span>
            <p className="text-h2">{heading}</p>
            <p className="max-w-[28rem] text-muted-foreground">{text}</p>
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
        return detail.isError ? (
            <LoadFailed onRetry={() => void detail.refetch()} />
        ) : (
            <span aria-hidden="true" className="m-skel min-h-[28rem] rounded-panel" />
        );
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
