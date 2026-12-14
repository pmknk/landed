import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    workerPlatformOf,
    type TerminalSession,
    type TerminalStart,
    type WorkerSummary,
    type WorkerTicketRun,
} from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    FILLS_FRAME,
    LoadFailed,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
    WorkspacePath,
} from '@landed/web-shell';
import { Monitor, SquareTerminal } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    relativeTime,
    shownVersion,
    useNow,
    workerQueries,
    workerRepositoriesQuery,
    WorkerStatusBadge,
} from '../../../entities/worker';
import {
    NewTerminalPopover,
    useOpenTerminal,
    type LocatedRepository,
} from '../../../features/new-terminal';
import { OpenOnMachineMenu } from '../../../features/open-on-machine';
import { TerminalView } from '../../../features/terminal';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { WorkerCard } from '../../../widgets/worker-card';

/** How often the page reads the worker, its terminals and its ticket runs again. */
const REFRESH_INTERVAL_MS = 10_000;

/** The worker page's tabs. */
export const WorkerTab = { Overview: 'overview', Terminal: 'terminal', Pages: 'pages' } as const;
export type WorkerTab = (typeof WorkerTab)[keyof typeof WorkerTab];

/** The dot of each kind of terminal in "Your terminals". */
const START_DOT: Record<TerminalStart, string> = {
    claude: 'bg-[#d97757]',
    shell: 'bg-[#3fb950]',
    resume: 'bg-[#8b93ff]',
};

export const workerPagePath = (workerId: string, tab: WorkerTab = WorkerTab.Overview): string =>
    `${WorkspacePath.Workers}/${encodeURIComponent(workerId)}${tab === WorkerTab.Overview ? '' : `/${tab}`}`;

export interface WorkerPageProps {
    readonly workspaceId: string;
    readonly workerId: string;
    /** The signed-in person, to say "Yours" on a worker they added. */
    readonly currentUserId: string;
    readonly tab: WorkerTab;
    /** The terminal shown on the Terminal tab; the newest when absent. */
    readonly sessionId?: string | undefined;
    readonly onSelectSession: (sessionId: string | undefined) => void;
    /**
     * Another domain's Pages tab (ADR 0017), e.g. web-pages' pages from this worker's folders;
     * without it there is no Pages tab.
     */
    readonly pages?: { readonly count: number; readonly panel: ReactNode };
}

/**
 * `/workers/$workerId`: one worker. Its header (machine name, status, "Yours", OS, version, how
 * many ticket runs go on it, "New terminal"), then the tabs Overview (what the Workers list
 * shows, and its ticket runs) and Terminal (the person's terminals on this machine, the agents
 * running here, and the shown terminal).
 */
export function WorkerPage({
    workspaceId,
    workerId,
    currentUserId,
    tab,
    sessionId,
    onSelectSession,
    pages,
}: WorkerPageProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const list = useQuery({
        ...workerQueries.list(api, workspaceId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });
    const repositories = useQuery(workerRepositoriesQuery(api, workspaceId)).data?.repositories;
    const terminals = useQuery({
        ...workerQueries.terminals(api, workspaceId, workerId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });
    const runs = useQuery({
        ...workerQueries.ticketRuns(api, workspaceId, workerId),
        refetchInterval: REFRESH_INTERVAL_MS,
    });
    const worker = list.data?.workers.find(({ id }) => id === workerId);
    useDocumentTitle(worker ? t('worker.title', { name: worker.name }) : t('title'));
    usePageBreadcrumb(
        worker
            ? [
                  { label: tCommon('workspaceNav.workers'), to: WorkspacePath.Workers },
                  { label: worker.name, to: workerPagePath(worker.id) },
              ]
            : undefined,
    );

    if (list.isError) return <LoadFailed onRetry={() => void list.refetch()} />;
    if (!list.data) {
        return (
            <div aria-busy="true" className="flex flex-col gap-3">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
            </div>
        );
    }
    if (!worker) return <p className="text-muted-foreground">{t('worker.notFound')}</p>;

    const located: LocatedRepository[] = (repositories ?? []).flatMap((repository) =>
        repository.locations
            .filter((location) => location.workerId === worker.id)
            .map(({ folder }) => ({ key: repository.key, folder })),
    );
    const running = runs.data?.running ?? [];
    const sessions = terminals.data?.sessions ?? [];
    const canOpen = terminals.data?.enabled === true && terminals.data.allowed;
    const shown = sessions.find(({ id }) => id === sessionId) ?? sessions[0];

    const popover = (trigger?: (label: string) => ReactNode) => (
        <NewTerminalPopover
            workspaceId={workspaceId}
            workerId={worker.id}
            repositories={located}
            tickets={runs.data?.recent ?? []}
            recentSessions={runs.data?.recentSessions ?? []}
            onOpened={(session) => onSelectSession(session.id)}
            trigger={trigger}
        />
    );

    return (
        <div className="flex flex-col gap-5 min-[51.25rem]:has-[[data-fills-frame]]:min-h-0 min-[51.25rem]:has-[[data-fills-frame]]:flex-1">
            <WorkerHeader
                worker={worker}
                yours={worker.createdBy === currentUserId}
                running={running.length}
                action={
                    <>
                        {located.length > 0 && (
                            <OpenOnMachineMenu
                                workspaceId={workspaceId}
                                workerId={worker.id}
                                workerName={worker.name}
                                platform={workerPlatformOf(worker.host)}
                                folders={located.map(({ key, folder }) => ({
                                    path: folder,
                                    label: `${key} · ${folder}`,
                                }))}
                                disabled={worker.status !== 'online'}
                            />
                        )}
                        {canOpen && popover()}
                    </>
                }
            />
            <WorkerTabs
                workerId={worker.id}
                terminalCount={sessions.length}
                pageCount={pages?.count}
            />
            {tab === WorkerTab.Pages ? (
                pages?.panel
            ) : tab === WorkerTab.Overview ? (
                <div className="flex flex-col gap-5">
                    <WorkerCard
                        workspaceId={workspaceId}
                        worker={worker}
                        repositories={repositories ?? []}
                    />
                    <RunningList runs={running} />
                </div>
            ) : (
                <TerminalTab
                    workspaceId={workspaceId}
                    worker={worker}
                    state={terminals.data}
                    sessions={sessions}
                    shown={shown}
                    running={running}
                    onSelectSession={onSelectSession}
                    emptyAction={
                        canOpen
                            ? popover((label) => (
                                  <Button
                                      type="button"
                                      variant="outline"
                                      className="border-[#2c2f35] bg-[#1b1d21] text-[#e4e5e9] hover:bg-[#23252a]"
                                  >
                                      {label}
                                  </Button>
                              ))
                            : null
                    }
                />
            )}
        </div>
    );
}

function WorkerHeader({
    worker,
    yours,
    running,
    action,
}: {
    readonly worker: WorkerSummary;
    readonly yours: boolean;
    readonly running: number;
    readonly action: ReactNode;
}) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const meta = [
        worker.host ? worker.host.os : t('metaUnknown'),
        worker.host
            ? t('worker.metaVersion', { version: shownVersion(worker.host.version) })
            : null,
        running > 0 ? t('worker.runs', { count: running }) : t('worker.noRuns'),
    ].filter((part): part is string => part !== null);
    return (
        <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-10 flex-none items-center justify-center rounded-[10px] bg-muted-bg text-text-2">
                <Monitor aria-hidden="true" className="size-5" strokeWidth={1.8} />
            </span>
            <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {worker.name}
                    </h1>
                    <WorkerStatusBadge status={worker.status} />
                    {yours && <Badge variant="neutral">{t('worker.yours')}</Badge>}
                </div>
                <p className="text-small text-muted-foreground">{meta.join(' · ')}</p>
            </div>
            {action && <div className="flex gap-2">{action}</div>}
        </div>
    );
}

function WorkerTabs({
    workerId,
    terminalCount,
    pageCount,
}: {
    readonly workerId: string;
    readonly terminalCount: number;
    readonly pageCount: number | undefined;
}) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const linkClass =
        'inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2.5 pt-1 pb-2 text-label whitespace-nowrap text-muted-foreground no-underline transition-colors duration-200 hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-foreground forced-colors:aria-[current=page]:border-[Highlight]';
    return (
        <nav aria-label={t('worker.tabs')}>
            <ul className="flex min-w-0 gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--line)] [scrollbar-width:none]">
                <li>
                    <Link
                        to={workerPagePath(workerId)}
                        activeOptions={{ exact: true }}
                        className={linkClass}
                    >
                        {t('worker.tab.overview')}
                    </Link>
                </li>
                <li>
                    <Link
                        to={workerPagePath(workerId, WorkerTab.Terminal)}
                        activeOptions={{ includeSearch: false }}
                        className={linkClass}
                    >
                        {t('worker.tab.terminal')}
                        {terminalCount > 0 && (
                            <span
                                aria-label={t('worker.terminalCount', { count: terminalCount })}
                                className="rounded-full bg-muted-bg px-1.5 text-[0.6875rem] leading-[1.125rem] font-semibold"
                            >
                                {terminalCount}
                            </span>
                        )}
                    </Link>
                </li>
                {pageCount !== undefined && (
                    <li>
                        <Link
                            to={workerPagePath(workerId, WorkerTab.Pages)}
                            activeOptions={{ exact: true }}
                            className={linkClass}
                        >
                            {t('worker.tab.pages')}
                            {pageCount > 0 && (
                                <span className="rounded-full bg-muted-bg px-1.5 text-[0.6875rem] leading-[1.125rem] font-semibold">
                                    {pageCount}
                                </span>
                            )}
                        </Link>
                    </li>
                )}
            </ul>
        </nav>
    );
}

function RunningList({ runs }: { readonly runs: readonly WorkerTicketRun[] }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h2 id={headingId} className="text-h2">
                {t('worker.runningHeading')}
            </h2>
            {runs.length === 0 ? (
                <p className="text-muted-foreground">{t('worker.noRunning')}</p>
            ) : (
                <ul className="flex flex-col gap-1.5">
                    {runs.map((run) => (
                        <li key={run.ticketId} className="flex items-baseline gap-2">
                            <span className="font-mono text-mono-sm font-semibold">{run.key}</span>
                            <span className="min-w-0 truncate">{run.title}</span>
                            <span className="text-small text-muted-foreground">
                                {[run.currentNodeTitle, run.status].filter(Boolean).join(' · ')}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

interface TerminalTabProps {
    readonly workspaceId: string;
    readonly worker: WorkerSummary;
    readonly state: { enabled: boolean; allowed: boolean; connected: boolean } | undefined;
    readonly sessions: readonly TerminalSession[];
    readonly shown: TerminalSession | undefined;
    readonly running: readonly WorkerTicketRun[];
    readonly onSelectSession: (sessionId: string | undefined) => void;
    readonly emptyAction: ReactNode;
}

/** The Terminal tab: the person's terminals and the agents here, beside the shown terminal. */
function TerminalTab({
    workspaceId,
    worker,
    state,
    sessions,
    shown,
    running,
    onSelectSession,
    emptyAction,
}: TerminalTabProps) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const now = useNow(30_000);
    const openTerminal = useOpenTerminal(workspaceId, worker.id);
    const yoursId = useId();
    const agentsId = useId();

    if (state === undefined) {
        return <span aria-hidden="true" className="m-skel h-64 w-full rounded-box" />;
    }
    if (!state.enabled || !state.allowed) {
        return (
            <div className="flex items-start gap-2.5 rounded-box border border-line bg-surface px-4 py-3.5">
                <SquareTerminal
                    aria-hidden="true"
                    className="mt-0.5 size-4 flex-none text-muted-foreground"
                />
                <p>{state.enabled ? t('terminal.notAllowed') : t('terminal.off')}</p>
            </div>
        );
    }

    const openOnRun = (run: WorkerTicketRun) =>
        openTerminal.mutate(
            {
                target: { kind: 'ticket', ticketKey: run.key, repositoryKey: run.repositoryKey },
                start: run.sessionId ? 'resume' : 'claude',
                resumeSessionId: run.sessionId,
            },
            {
                onSuccess: (session) => onSelectSession(session.id),
                onError: () => announce(t('terminal.openFailedGeneric')),
            },
        );

    return (
        <div
            {...FILLS_FRAME}
            className="flex min-h-[32rem] flex-col overflow-hidden rounded-panel border border-line bg-surface md:flex-row min-[51.25rem]:min-h-0 min-[51.25rem]:flex-1"
        >
            <aside
                aria-label={t('terminal.sessionsLabel')}
                className="relative flex flex-none flex-col gap-3.5 overflow-auto border-line px-2.5 py-3 md:w-67 md:border-e"
            >
                {!state.connected && (
                    <p className="rounded-[8px] bg-warn-bg px-2 py-1.5 text-small text-warn-text">
                        {t('terminal.offline')}
                    </p>
                )}
                <div>
                    <h2
                        id={yoursId}
                        className="px-1.5 pb-1.5 text-small font-medium text-muted-foreground"
                    >
                        {t('terminal.yourTerminals')}
                    </h2>
                    {sessions.length === 0 ? (
                        <p className="px-1.5 text-small text-muted-foreground">
                            {t('terminal.noTerminals')}
                        </p>
                    ) : (
                        <ul aria-labelledby={yoursId} className="flex flex-col gap-0.5">
                            {sessions.map((session) => {
                                const selected = session.id === shown?.id;
                                const where =
                                    session.ticketKey ??
                                    session.folder.split('/').pop() ??
                                    session.folder;
                                return (
                                    <li key={session.id}>
                                        <button
                                            type="button"
                                            aria-pressed={selected}
                                            onClick={() => onSelectSession(session.id)}
                                            className={`flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-start hover:bg-muted-bg/70 ${selected ? 'bg-muted-bg' : ''}`}
                                        >
                                            <span
                                                aria-hidden="true"
                                                className={`size-1.75 flex-none rounded-full ${START_DOT[session.start]}`}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-mono text-[0.78rem]">
                                                    {session.label}
                                                </span>
                                                <span className="block truncate text-small text-muted-foreground">
                                                    {session.branch
                                                        ? `${where} · ${session.branch}`
                                                        : where}
                                                </span>
                                            </span>
                                            <span className="text-[0.6875rem] text-faint">
                                                {relativeTime(
                                                    session.startedAt,
                                                    now,
                                                    i18n.language,
                                                )}
                                            </span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
                <div>
                    <h2
                        id={agentsId}
                        className="px-1.5 pb-1.5 text-small font-medium text-muted-foreground"
                    >
                        {t('terminal.agents')}
                    </h2>
                    {running.length === 0 ? (
                        <p className="px-1.5 text-small text-muted-foreground">
                            {t('terminal.noAgents')}
                        </p>
                    ) : (
                        <ul aria-labelledby={agentsId} className="flex flex-col gap-0.5">
                            {running.map((run) => (
                                <li
                                    key={run.ticketId}
                                    className="flex items-center gap-2 rounded-[8px] px-2 py-1.5"
                                >
                                    <span
                                        aria-hidden="true"
                                        className="m-pulse size-1.75 flex-none rounded-full bg-link"
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[0.78rem] font-medium">
                                            {run.key} · {run.title}
                                        </span>
                                        <span className="block truncate text-small text-muted-foreground">
                                            {[run.repositoryKey, run.currentNodeTitle, run.status]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </span>
                                    </span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        aria-label={t('terminal.openOnRun', { branch: run.branch })}
                                        title={t('terminal.openOnRun', { branch: run.branch })}
                                        className="size-6.5 p-0"
                                        disabled={openTerminal.isPending}
                                        onClick={() => openOnRun(run)}
                                    >
                                        <SquareTerminal aria-hidden="true" className="size-3.5!" />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className="mx-2 mt-1.5 text-[0.71875rem] leading-4 text-faint">
                        {t('terminal.agentsHint')}
                    </p>
                </div>
            </aside>
            {shown ? (
                <TerminalView
                    key={shown.id}
                    workspaceId={workspaceId}
                    workerId={worker.id}
                    session={shown}
                    onEnded={() => onSelectSession(undefined)}
                />
            ) : (
                <section
                    aria-label={t('terminal.panelEmpty')}
                    className="flex min-h-80 flex-1 flex-col items-center justify-center gap-2 bg-[#0d0e10] text-[0.8125rem] text-[#a8acb3]"
                >
                    <span>{t('terminal.empty')}</span>
                    {emptyAction}
                </section>
            )}
        </div>
    );
}
