import { useCallback, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { isTicketFinished, type Project, type TicketDetail } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from '@landed/design-system';
import { projectQueries } from '@landed/web-projects';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    TranslatedMarkdown,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
    useProvidePageContext,
    WorkspacePath,
} from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import { useTranslation } from 'react-i18next';
import { CornerDownRight, MessagesSquare, Pencil } from 'lucide-react';
import {
    PriorityChip,
    reasonText,
    TicketStatusBadge,
    TicketTags,
    ticketQueries,
} from '../../../entities/ticket';
import { TicketActions } from '../../../features/act-on-ticket';
import { NewTicketDialog } from '../../../features/create-ticket';
import {
    latestRunOf,
    RerunStepDialog,
    rerunOf,
    type RerunKind,
} from '../../../features/rerun-step';
import {
    DeleteDraftButton,
    RunPipelineButton,
    StartAgainButton,
    StartTicketButton,
} from '../../../features/start-ticket';
import { RunTab } from '../../../widgets/ticket-run';
import { AnalyzeWithAiButton } from '../../../features/analyze-with-ai';
import { TicketTimeline } from '../../../widgets/ticket-timeline';
import { AgentNotes } from './AgentNotes';
import { TicketMemory } from './TicketMemory';
import { TicketWorktreeCard } from '../../../widgets/ticket-worktree';
import { TicketMoreActions } from './TicketMoreActions';
import { TicketRepositories } from './TicketRepositories';
import { TicketRuns } from './TicketRuns';
import { SubTickets } from './SubTickets';
import { WorkerWaitNotice } from './WorkerWaitNotice';
import { projectTicketsPath, ticketPagePath } from '../../../shared/config/ticket-paths';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, relativeTime, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

const NOT_FOUND = 404;

/** What the ticket page gives its map: the ticket, and what a click on a block does. */
export interface TicketMapSlot {
    readonly ticket: TicketDetail;
    /** Scrolls the timeline to the block's last run. */
    readonly onNodeClick: (nodeId: string) => void;
    /**
     * A block's context menu on the map: "Restart step" or "Run from this step" when the block
     * may run again (true), else nothing (false).
     */
    readonly onNodeContextMenu: (nodeId: string) => boolean;
}

export interface TicketPageProps {
    readonly workspaceId: string;
    readonly projectId: string;
    readonly ticketNumber: number;
    /** The ticket's pipeline map, which the pipeline package draws (composed by the app). */
    readonly renderMap: (slot: TicketMapSlot) => ReactNode;
    /**
     * The Tests tab (`?tab=tests`): the ticket's test results and test changes, and the count
     * on its tab, which the library package draws (composed by the app); no tab without it.
     */
    readonly renderTests?: TicketTestsSlot;
    /** More header actions another package draws ("Open in Conductor"), composed by the app. */
    readonly renderHeaderActions?: (ticket: TicketDetail) => ReactNode;
    /** The tab open: the ticket's overview, or its Run tab (`?tab=run`). */
    readonly tab?: TicketTab;
    /** The Run tab's step (`?step=`): a run's id, or `all`. */
    readonly step?: string;
    /** A run log entry to show and mark on the Run tab (`?entry=`). */
    readonly entry?: number;
    readonly onTab?: (tab: TicketTab) => void;
    readonly onStep?: (step: string | undefined) => void;
}

/** The ticket page's tabs. */
export type TicketTab = 'overview' | 'run' | 'tests';

/** The Tests tab's content and its tab's count, for a ticket. */
export interface TicketTestsSlot {
    readonly panel: (ticket: TicketDetail) => ReactNode;
    readonly badge: (ticket: TicketDetail) => ReactNode;
}

/**
 * `/projects/$projectId/tickets/$ticketNumber`: the ticket's key and title, its type and labels,
 * who created it, when it started and what it cost, its status with "Retry" and "Stop ticket"
 * (a draft: "Edit", "Delete", "Run pipeline" and "Start"; a ticket that is done or stopped:
 * "Run pipeline" and "Start again"),
 * why it is stuck or stopped, then its pipeline with the block it is at, its timeline
 * (answering what it waits on in place), its runs newest first, each of one pipeline,
 * and beside it its details, its repositories and description. Read again every few seconds until it is done
 * or stopped.
 */
export function TicketPage({
    workspaceId,
    projectId,
    ticketNumber,
    renderMap,
    renderTests,
    renderHeaderActions,
    tab = 'overview',
    step,
    entry,
    onTab,
    onStep,
}: TicketPageProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const ticket = useQuery(ticketQueries.detail(api, workspaceId, projectId, ticketNumber));
    const project = useQuery(projectQueries.detail(api, workspaceId, projectId));
    const key = ticket.data?.key;
    useDocumentTitle(key ? `${key} ${ticket.data?.title ?? ''}` : t('ticket.titleFallback'));
    // What "Ask AI" attaches to a message asked from this page.
    useProvidePageContext(
        ticket.data
            ? {
                  kind: 'ticket',
                  id: ticket.data.id,
                  title: `${ticket.data.key} ${ticket.data.title}`,
              }
            : null,
    );
    usePageBreadcrumb(
        project.data && key
            ? [
                  { label: tCommon('workspaceNav.projects'), to: WorkspacePath.Projects },
                  { label: project.data.name, to: projectTicketsPath(projectId) },
                  { label: key, to: `${projectTicketsPath(projectId)}/tickets/${ticketNumber}` },
              ]
            : undefined,
    );

    if (ticket.data) {
        return (
            <TicketView
                workspaceId={workspaceId}
                ticket={ticket.data}
                project={project.data}
                renderMap={renderMap}
                renderTests={renderTests}
                renderHeaderActions={renderHeaderActions}
                tab={tab}
                step={step}
                entry={entry}
                onTab={onTab ?? (() => undefined)}
                onStep={onStep ?? (() => undefined)}
            />
        );
    }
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
    project,
    renderMap,
    renderTests,
    renderHeaderActions,
    tab,
    step,
    entry,
    onTab,
    onStep,
}: {
    readonly renderHeaderActions: ((ticket: TicketDetail) => ReactNode) | undefined;
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly project: Project | undefined;
    readonly renderMap: (slot: TicketMapSlot) => ReactNode;
    readonly renderTests: TicketTestsSlot | undefined;
    readonly tab: TicketTab;
    readonly step: string | undefined;
    readonly entry: number | undefined;
    readonly onTab: (tab: TicketTab) => void;
    readonly onStep: (step: string | undefined) => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const navigate = useNavigate();
    const [editing, setEditing] = useState(false);
    const [rerun, setRerun] = useState<{ nodeId: string; kind: RerunKind } | null>(null);
    const reason = ticket.reason;
    const draft = ticket.status === 'draft';
    const again = ticket.earlierRuns.length > 0;
    const notDone = ticket.subTicketCount - ticket.subTicketsDone;
    const runNote = notDone > 0 ? t('subTickets.notDone', { count: notDone }) : undefined;
    const onNodeClick = useCallback((nodeId: string) => {
        const items = document.querySelectorAll<HTMLElement>(
            `[data-timeline="current"] [data-node-id="${CSS.escape(nodeId)}"]`,
        );
        const item = items[items.length - 1];
        if (item === undefined) return;
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        item.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
        item.querySelector<HTMLElement>('article')?.focus({ preventScroll: true });
        item.dataset['flash'] = 'true';
        window.setTimeout(() => delete item.dataset['flash'], 1200);
    }, []);
    // A block's context menu on the map: run it again when it may.
    const onNodeContextMenu = (nodeId: string): boolean => {
        const run = latestRunOf(ticket, nodeId);
        const kind = run === undefined ? null : rerunOf(ticket, run);
        if (kind === null) return false;
        setRerun({ nodeId, kind });
        return true;
    };
    return (
        <div className="flex flex-col gap-6">
            {rerun !== null && (
                <RerunStepDialog
                    workspaceId={workspaceId}
                    ticket={ticket}
                    nodeId={rerun.nodeId}
                    kind={rerun.kind}
                    open
                    onOpenChange={(open) => {
                        if (!open) setRerun(null);
                    }}
                />
            )}
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <p className="flex flex-wrap items-center gap-2 font-mono text-mono-sm text-muted-foreground">
                        {ticket.key}
                        {ticket.parentNumber !== null && ticket.parentKey !== null && (
                            <span className="inline-flex items-center gap-1 font-sans text-small">
                                <CornerDownRight aria-hidden="true" className="size-3.5" />
                                {t('subTickets.of')}
                                <Link
                                    to={ticketPagePath(ticket.projectId, ticket.parentNumber)}
                                    className="text-link underline underline-offset-3"
                                >
                                    {ticket.parentKey}
                                    {ticket.parentTitle !== null ? ` ${ticket.parentTitle}` : ''}
                                </Link>
                            </span>
                        )}
                        {ticket.chat !== null && (
                            <span className="inline-flex items-center gap-1 font-sans text-small">
                                <MessagesSquare aria-hidden="true" className="size-3.5" />
                                {t('ticket.fromChat')}
                                <Link
                                    to="/chats/$chatId"
                                    params={{ chatId: ticket.chat.id }}
                                    className="text-link underline underline-offset-3"
                                >
                                    {ticket.chat.title}
                                </Link>
                            </span>
                        )}
                    </p>
                    <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {ticket.title}
                    </h1>
                    {(ticket.priority !== null ||
                        ticket.type !== null ||
                        ticket.labels.length > 0) && (
                        <span className="flex flex-wrap items-center gap-1">
                            <PriorityChip priority={ticket.priority} />
                            <TicketTags
                                type={ticket.type}
                                labels={ticket.labels}
                                types={project?.ticketTypes ?? []}
                            />
                        </span>
                    )}
                    <p className="text-text-2">
                        {[
                            t('ticket.createdBy', { name: ticket.createdByName }),
                            t(draft ? 'ticket.created' : 'ticket.started', {
                                when: relativeTime(ticket.createdAt, now, i18n.language),
                            }),
                            again ? t('ticket.runNumber', { number: ticket.runNumber }) : null,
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
                            ticket.budgetUsd !== null
                                ? t('ticket.spentOf', {
                                      spent: usd(ticket.costUsd, i18n.language),
                                      budget: usd(ticket.budgetUsd, i18n.language),
                                  })
                                : ticket.costUsd > 0
                                  ? t('ticket.spent', {
                                        spent: usd(ticket.costUsd, i18n.language),
                                    })
                                  : null,
                        ]
                            .filter((part) => part !== null)
                            .join(' · ')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <TicketStatusBadge
                        status={ticket.status}
                        waitingOn={ticket.waitingOn}
                        pipelineName={ticket.pipelineName}
                    />
                    {draft ? (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={!project}
                                onClick={() => setEditing(true)}
                            >
                                <Pencil aria-hidden="true" />
                                {t('draft.edit')}
                            </Button>
                            <DeleteDraftButton
                                workspaceId={workspaceId}
                                ticket={ticket}
                                onDeleted={() =>
                                    void navigate({ to: projectTicketsPath(ticket.projectId) })
                                }
                            />
                            <RunPipelineButton
                                workspaceId={workspaceId}
                                ticket={ticket}
                                note={runNote}
                            />
                            <StartTicketButton
                                workspaceId={workspaceId}
                                projectId={ticket.projectId}
                                number={ticket.number}
                                ticketKey={ticket.key}
                            />
                        </>
                    ) : isTicketFinished(ticket.status) && ticket.kind === 'pipeline' ? (
                        <>
                            <RunPipelineButton
                                workspaceId={workspaceId}
                                ticket={ticket}
                                note={runNote}
                            />
                            <StartAgainButton workspaceId={workspaceId} ticket={ticket} />
                        </>
                    ) : tab === 'run' ? null : (
                        // The Run tab's strip has these.
                        <TicketActions workspaceId={workspaceId} ticket={ticket} />
                    )}
                    {ticket.kind === 'pipeline' ? renderHeaderActions?.(ticket) : null}
                    {!draft && <TicketMoreActions workspaceId={workspaceId} ticket={ticket} />}
                </div>
            </header>
            {draft && project && (
                <NewTicketDialog
                    workspaceId={workspaceId}
                    project={project}
                    open={editing}
                    onOpenChange={setEditing}
                    onCreated={() => undefined}
                    draft={ticket}
                />
            )}
            <Tabs
                value={tab}
                onValueChange={(value) =>
                    onTab(value === 'run' ? 'run' : value === 'tests' ? 'tests' : 'overview')
                }
                className="gap-5"
            >
                <TabsList aria-label={t('runTab.tabs.label')}>
                    <TabsTrigger value="overview">{t('runTab.tabs.overview')}</TabsTrigger>
                    <TabsTrigger value="run" className="gap-1.5">
                        {t('runTab.tabs.run')}
                        {(ticket.status === 'running' || ticket.status === 'waiting') && (
                            <span className="relative flex size-2">
                                <span
                                    aria-hidden="true"
                                    className="absolute inline-flex size-full rounded-full bg-ok opacity-60 motion-safe:animate-ping"
                                />
                                <span className="relative inline-flex size-2 rounded-full bg-ok" />
                                <span className="sr-only">{t('runTab.tabs.live')}</span>
                            </span>
                        )}
                    </TabsTrigger>
                    {renderTests && !draft && (
                        <TabsTrigger value="tests" className="gap-1.5">
                            {t('runTab.tabs.tests')}
                            {renderTests.badge(ticket)}
                        </TabsTrigger>
                    )}
                </TabsList>
                <TabsContent value="overview" className="flex flex-col gap-6">
                    {draft && (
                        <Alert variant="info">
                            <AlertDescription className="text-body">
                                {t('draft.note')}
                            </AlertDescription>
                        </Alert>
                    )}
                    {reason && (ticket.status === 'stuck' || ticket.status === 'stopped') && (
                        <Alert variant={ticket.status === 'stuck' ? 'err' : 'warn'}>
                            <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-body">
                                <span>{reasonText(t, reason)}</span>
                                {reason.code !== 'stoppedByPerson' && (
                                    <AnalyzeWithAiButton
                                        ticket={ticket}
                                        run={
                                            ticket.runs
                                                .filter(({ nodeId }) => nodeId === reason.nodeId)
                                                .at(-1) ?? null
                                        }
                                    />
                                )}
                            </AlertDescription>
                        </Alert>
                    )}
                    {!draft && ticket.workerWait !== null && (
                        <WorkerWaitNotice wait={ticket.workerWait} />
                    )}
                    {!draft && (
                        <section aria-labelledby="ticket-map" className="flex flex-col gap-2">
                            <h2 id="ticket-map" className="text-h3">
                                {again
                                    ? t('pipeline.headingRun', { number: ticket.runNumber })
                                    : t('pipeline.heading')}
                            </h2>
                            {renderMap({ ticket, onNodeClick, onNodeContextMenu })}
                        </section>
                    )}
                    <AgentNotes ticket={ticket} onOpenStep={(runId) => onStep(runId)} />
                    {!draft && <TicketMemory workspaceId={workspaceId} ticket={ticket} />}
                    {ticket.kind === 'pipeline' && (
                        <TicketRuns workspaceId={workspaceId} ticket={ticket} />
                    )}
                    {ticket.kind === 'pipeline' && ticket.parentNumber === null && (
                        <SubTickets workspaceId={workspaceId} ticket={ticket} project={project} />
                    )}
                    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
                        <section
                            aria-labelledby="ticket-timeline"
                            className="flex min-w-0 flex-col gap-3"
                        >
                            <h2 id="ticket-timeline" className={again ? 'text-h3' : 'sr-only'}>
                                {again
                                    ? t('ticket.timelineRun', { number: ticket.runNumber })
                                    : t('ticket.timeline')}
                            </h2>
                            {!draft && (
                                <div data-timeline="current">
                                    <TicketTimeline workspaceId={workspaceId} ticket={ticket} />
                                </div>
                            )}
                        </section>
                        <aside className="flex flex-col gap-4" aria-label={t('ticket.about')}>
                            <Details workspaceId={workspaceId} ticket={ticket} />
                            <TicketWorktreeCard workspaceId={workspaceId} ticket={ticket} />
                            <TicketRepositories ticket={ticket} />
                            <section className="flex flex-col gap-2 rounded-box border border-line px-4.5 py-4">
                                <h2 className="text-h3">{t('memory.about')}</h2>
                                <p className="text-small text-text-2">{t('memory.aboutText')}</p>
                            </section>
                            {ticket.description !== '' && (
                                <section className="flex flex-col gap-2 rounded-box border border-line px-4.5 py-4">
                                    <h2 className="text-h3">{t('ticket.description')}</h2>
                                    <TranslatedMarkdown className="text-text-2">
                                        {ticket.description}
                                    </TranslatedMarkdown>
                                </section>
                            )}
                        </aside>
                    </div>
                </TabsContent>
                {renderTests && (
                    <TabsContent value="tests">
                        {tab === 'tests' && renderTests.panel(ticket)}
                    </TabsContent>
                )}
                <TabsContent value="run">
                    {tab === 'run' && (
                        <RunTab
                            workspaceId={workspaceId}
                            ticket={ticket}
                            step={step}
                            entry={entry}
                            onStep={onStep}
                        />
                    )}
                </TabsContent>
            </Tabs>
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
        [
            t('details.pipeline'),
            ticket.pipelineName !== null && ticket.pipelineId !== null ? (
                <Link
                    key="pipeline"
                    to="/projects/$projectId/pipelines/$pipelineId"
                    params={{ projectId: ticket.projectId, pipelineId: ticket.pipelineId }}
                    className="text-link underline underline-offset-3"
                >
                    {t('details.pipelineVersion', {
                        name: ticket.pipelineName,
                        version: ticket.pipelineVersion,
                    })}
                </Link>
            ) : (
                t('details.version', { version: ticket.pipelineVersion })
            ),
        ],
        [
            t('details.agents'),
            <span
                key="agents"
                title={t(ticket.pinAgents ? 'details.agentsPinnedHint' : 'details.agentsLiveHint')}
            >
                {t(ticket.pinAgents ? 'details.agentsPinned' : 'details.agentsLive')}
            </span>,
        ],
    ];
    return (
        <section className="flex flex-col gap-4 rounded-box border border-line px-4.5 py-4">
            <h2 className="text-h3">{t('details.heading')}</h2>
            <dl className="flex flex-col gap-3">
                {rows.map(([label, value]) => (
                    <div key={label} className="flex min-w-0 flex-col gap-0.5">
                        <dt className="text-small text-muted-foreground">{label}</dt>
                        <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
                    </div>
                ))}
            </dl>
            {ticket.loops.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-line pt-3">
                    <h3 className="text-small font-medium text-muted-foreground">
                        {t('details.loops')}
                    </h3>
                    <ul className="flex flex-col gap-2">
                        {ticket.loops.map((loop) => {
                            const used = loop.max > 0 && loop.count >= loop.max;
                            return (
                                <li key={loop.edgeId} className="flex min-w-0 items-start gap-3">
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate" title={loop.targetTitle}>
                                            {t('details.loopTo', { target: loop.targetTitle })}
                                        </span>
                                        <span
                                            className="truncate text-small text-muted-foreground"
                                            title={loop.sourceTitle}
                                        >
                                            {t('details.loopFrom', { source: loop.sourceTitle })}
                                        </span>
                                    </span>
                                    <span
                                        aria-label={t('details.loopUsed', {
                                            count: loop.count,
                                            max: loop.max,
                                        })}
                                        className={`shrink-0 rounded-full border px-2 py-0.5 text-small tabular-nums ${
                                            used
                                                ? 'border-warn-line bg-warn-bg text-warn-text'
                                                : loop.count > 0
                                                  ? 'border-info-line bg-info-bg text-info-text'
                                                  : 'border-line text-muted-foreground'
                                        }`}
                                    >
                                        {loop.count} / {loop.max}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </section>
    );
}
