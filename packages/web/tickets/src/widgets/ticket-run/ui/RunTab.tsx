import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { isTicketFinished, type RunLogEntry, type TicketDetail } from '@landed/contracts';
import { Badge, Button, Progress } from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import {
    CircleCheck,
    Coins,
    GitBranch,
    Hourglass,
    ListTree,
    PauseCircle,
    Timer,
    WifiOff,
    Workflow,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRunLog } from '../../../entities/run-log';
import { TicketStatusBadge } from '../../../entities/ticket';
import { TicketActions } from '../../../features/act-on-ticket';
import { AnalyzeWithAiButton } from '../../../features/analyze-with-ai';
import { RestartStepButton, restartableRun } from '../../../features/rerun-step';
import { StartTicketButton } from '../../../features/start-ticket';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, relativeTime, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';
import { clockOf } from '../model/log';
import { ALL_STEPS, currentStep, hasTries, stepsOf, type RunStep } from '../model/steps';
import { RunLogView } from './RunLogView';
import { StepList, StepMark } from './StepList';
import { StepPanel } from './StepPanel';

export interface RunTabProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** The step in the URL (a run's id or `all`); none opens the current step, or the summary. */
    readonly step: string | undefined;
    /** A log entry in the URL to show and mark (from an Ask AI answer's link). */
    readonly entry?: number | undefined;
    readonly onStep: (step: string | undefined) => void;
}

/**
 * The ticket's Run tab: a strip with the run's number, pipeline, status, time, cost and worker;
 * the run's path; the log of the step picked (or of all steps); and the step's inputs, prompt
 * and outputs. Before the run starts it says what it waits for; once it is over it opens on a
 * summary, with the full log a click away.
 */
export function RunTab({ workspaceId, ticket, step, entry, onStep }: RunTabProps) {
    const finished = isTicketFinished(ticket.status);
    const live = !finished && ticket.status !== 'draft';
    const log = useRunLog(workspaceId, ticket.projectId, ticket.number, live);
    const api = useApiClient();
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const worker = workers.data?.workers.find(({ id }) => id === ticket.workerId);
    const steps = useMemo(() => stepsOf(ticket), [ticket]);

    if (ticket.status === 'draft' || ticket.runs.length === 0) {
        return (
            <NotStarted
                workspaceId={workspaceId}
                ticket={ticket}
                workerName={worker?.name ?? null}
                workerOnline={worker?.status === 'online'}
            />
        );
    }

    const selected =
        step === ALL_STEPS || steps.some(({ key, run }) => key === step && run !== null)
            ? step
            : undefined;
    const header = (
        <RunHeader
            workspaceId={workspaceId}
            ticket={ticket}
            workerName={worker?.name ?? null}
            workerStatus={worker?.status ?? null}
            workerSeenAt={worker?.lastSeenAt ?? null}
        />
    );
    if (finished && selected === undefined) {
        return (
            <div className="flex flex-col gap-4">
                {header}
                <RunSummary ticket={ticket} steps={steps} items={log.items} onStep={onStep} />
            </div>
        );
    }
    const open = selected ?? currentStep(steps)?.key ?? ALL_STEPS;
    const picked = steps.find(({ key }) => key === open);
    const entries: RunLogEntry[] =
        picked?.run == null
            ? []
            : log.items.filter(({ runId }) => runId === picked.run?.id).map(({ entry }) => entry);
    const offline = live && worker !== undefined && worker.status === 'offline';
    return (
        <div className="flex flex-col gap-4">
            {header}
            {offline && <OfflineNotice workerName={worker.name} since={worker.lastSeenAt} />}
            {live && !offline && (
                <HungNotice workspaceId={workspaceId} ticket={ticket} items={log.items} />
            )}
            <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_21rem]">
                <div className="min-w-0 lg:sticky lg:top-4">
                    <StepList
                        workspaceId={workspaceId}
                        ticket={ticket}
                        steps={steps}
                        selected={open}
                        onSelect={onStep}
                    />
                </div>
                <RunLogView
                    workspaceId={workspaceId}
                    ticket={ticket}
                    steps={steps}
                    selected={open}
                    items={log.items}
                    loaded={log.loaded}
                    workerName={worker?.name ?? null}
                    live={live}
                    entry={entry}
                    onSelect={onStep}
                />
                {picked !== undefined && picked.kind !== 'start' && picked.kind !== 'done' ? (
                    <div className="min-w-0 lg:col-span-2 xl:sticky xl:top-4 xl:col-span-1">
                        <StepPanel
                            workspaceId={workspaceId}
                            ticket={ticket}
                            step={picked}
                            entries={entries}
                            workerName={worker?.name ?? null}
                        />
                    </div>
                ) : (
                    <AllStepsAside ticket={ticket} steps={steps} onStep={onStep} />
                )}
            </div>
        </div>
    );
}

/** A labelled fact of the header strip, with a dot between it and the next. */
function Fact({ icon, children }: { readonly icon?: ReactNode; readonly children: ReactNode }) {
    return (
        <span className="inline-flex items-center gap-1.5 text-small text-text-2 after:ml-2.5 after:text-line-3 after:content-['·'] last:after:hidden">
            {icon}
            {children}
        </span>
    );
}

/** The strip: run, pipeline, status, elapsed, cost against the budget, the worker; Stop. */
function RunHeader({
    workspaceId,
    ticket,
    workerName,
    workerStatus,
    workerSeenAt,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly workerName: string | null;
    readonly workerStatus: 'waiting' | 'online' | 'offline' | null;
    readonly workerSeenAt: string | null;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow(1_000);
    const started = ticket.runStartedAt ?? ticket.createdAt;
    const budget = ticket.budgetUsd;
    const finished = isTicketFinished(ticket.status);
    return (
        <section
            aria-label={t('runTab.header.label')}
            className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-line px-4 py-3"
        >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <Fact>
                    <strong className="font-semibold text-foreground">
                        {t('runTab.header.run', { number: ticket.runNumber })}
                    </strong>
                    <TicketStatusBadge status={ticket.status} waitingOn={ticket.waitingOn} />
                </Fact>
                {ticket.pipelineName !== null && (
                    <Fact icon={<Workflow aria-hidden="true" className="size-3.5" />}>
                        {t('details.pipelineVersion', {
                            name: ticket.pipelineName,
                            version: ticket.pipelineVersion,
                        })}
                    </Fact>
                )}
                <Fact icon={<Timer aria-hidden="true" className="size-3.5" />}>
                    <span className="tabular-nums" aria-label={t('runTab.header.elapsed')}>
                        {durationBetween(started, ticket.finishedAt, now, i18n.language)}
                    </span>
                </Fact>
                <Fact icon={<Coins aria-hidden="true" className="size-3.5" />}>
                    {budget !== null ? (
                        <>
                            <span>
                                <strong className="font-semibold text-foreground tabular-nums">
                                    {usd(ticket.costUsd, i18n.language)}
                                </strong>{' '}
                                {t('runTab.header.ofBudget', {
                                    budget: usd(budget, i18n.language),
                                })}
                            </span>
                            <span className="w-16">
                                <Progress
                                    value={Math.min(ticket.costUsd, budget)}
                                    max={budget || 1}
                                    tone={ticket.costUsd >= budget * 0.9 ? 'warn' : 'default'}
                                    aria-label={t('runTab.header.budget')}
                                />
                            </span>
                        </>
                    ) : (
                        <strong className="font-semibold text-foreground tabular-nums">
                            {usd(ticket.costUsd, i18n.language)}
                        </strong>
                    )}
                </Fact>
                <Fact>
                    {workerName === null ? (
                        <span className="text-muted-foreground">{t('runTab.header.noWorker')}</span>
                    ) : (
                        <>
                            <span
                                aria-hidden="true"
                                className={`size-2 rounded-full ${workerStatus === 'online' ? 'bg-ok' : 'border border-line-3'}`}
                            />
                            <span className="font-mono text-mono-sm text-foreground">
                                {workerName}
                            </span>
                            <span
                                className={
                                    workerStatus === 'online'
                                        ? 'text-ok-text'
                                        : 'text-muted-foreground'
                                }
                            >
                                {workerStatus === 'offline' && workerSeenAt !== null
                                    ? t('runTab.header.offlineSince', {
                                          when: relativeTime(workerSeenAt, now, i18n.language),
                                      })
                                    : t(`runTab.header.worker.${workerStatus ?? 'offline'}`)}
                            </span>
                        </>
                    )}
                </Fact>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <AnalyzeWithAiButton ticket={ticket} />
                <RestartStepButton workspaceId={workspaceId} ticket={ticket} />
                {!finished && <TicketActions workspaceId={workspaceId} ticket={ticket} />}
            </div>
        </section>
    );
}

/** How long a running agent step may write nothing to its log before the tab says so. */
const HUNG_AFTER_MS = 10 * 60_000;

/**
 * A running agent step that has written nothing to its log (no message, tool call or note)
 * for ten minutes: "No activity for 12 min", with "Restart step".
 */
function HungNotice({
    workspaceId,
    ticket,
    items,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly items: readonly { readonly runId: string; readonly entry: RunLogEntry }[];
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow(15_000);
    const run = restartableRun(ticket);
    if (run === null || run.kind !== 'agent' || run.status !== 'running') return null;
    let last = Date.parse(run.startedAt);
    for (const { runId, entry } of items) {
        if (runId !== run.id) continue;
        last = Math.max(last, Date.parse(entry.at));
    }
    const idle = now - last;
    if (idle < HUNG_AFTER_MS) return null;
    return (
        <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-warn-line bg-warn-bg/50 px-4 py-3"
        >
            <div className="flex items-start gap-3">
                <PauseCircle
                    aria-hidden="true"
                    className="mt-0.5 size-4 flex-none text-warn-text"
                />
                <div className="flex flex-col gap-0.5">
                    <p className="font-medium">
                        {t('rerun.hung', { minutes: Math.floor(idle / 60_000) })}
                    </p>
                    <p className="text-small text-text-2">
                        {t('rerun.hungText', { step: run.title })}
                    </p>
                </div>
            </div>
            <RestartStepButton workspaceId={workspaceId} ticket={ticket} />
        </div>
    );
}

/** The worker went away mid-run: the run waits for it, and what arrived before stays. */
function OfflineNotice({
    workerName,
    since,
}: {
    readonly workerName: string;
    readonly since: string | null;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    return (
        <div
            role="status"
            className="flex items-start gap-3 rounded-box border border-warn-line bg-warn-bg/50 px-4 py-3"
        >
            <WifiOff aria-hidden="true" className="mt-0.5 size-4 flex-none text-warn-text" />
            <div className="flex flex-col gap-0.5">
                <p className="font-medium">{t('runTab.offline.title', { worker: workerName })}</p>
                <p className="text-small text-text-2">
                    {since !== null
                        ? t('runTab.offline.since', {
                              when: relativeTime(since, now, i18n.language),
                          })
                        : null}{' '}
                    {t('runTab.offline.body')}
                </p>
            </div>
        </div>
    );
}

/** Beside the continuous log: the run's steps as a short summary. */
function AllStepsAside({
    ticket,
    steps,
    onStep,
}: {
    readonly ticket: TicketDetail;
    readonly steps: readonly RunStep[];
    readonly onStep: (step: string | undefined) => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const ran = steps.filter(
        ({ run, kind }) => run !== null && kind !== 'start' && kind !== 'done',
    );
    const loops = ticket.loops.reduce((sum, loop) => sum + loop.count, 0);
    return (
        <aside
            aria-label={t('runTab.summary.label')}
            className="flex flex-col gap-3 rounded-box border border-line px-4 py-3.5 lg:col-span-2 xl:col-span-1"
        >
            <h3 className="text-small font-semibold">{t('runTab.summary.heading')}</h3>
            <p className="text-small text-text-2">
                {[
                    t('runTab.summary.steps', { count: ran.length }),
                    loops > 0 ? t('runTab.summary.loops', { count: loops }) : null,
                    usd(ticket.costUsd, i18n.language),
                ]
                    .filter(Boolean)
                    .join(' · ')}
            </p>
            <p className="text-small text-muted-foreground">{t('runTab.summary.pick')}</p>
            <ul className="flex flex-col gap-1">
                {ran.map((step) => (
                    <li key={step.key}>
                        <button
                            type="button"
                            onClick={() => onStep(step.key)}
                            className="flex w-full items-center gap-2 rounded-ctl px-1.5 py-1 text-left text-small hover:bg-muted-bg"
                        >
                            <StepMark step={step} small />
                            <span className="truncate">
                                {step.title}
                                {hasTries(ticket, step.nodeId) && step.attempt > 1
                                    ? ` · ${t('run.try', { count: step.attempt })}`
                                    : ''}
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </aside>
    );
}

/** A finished run: what each step did, took and cost, its output; the full log one click away. */
function RunSummary({
    ticket,
    steps,
    items,
    onStep,
}: {
    readonly ticket: TicketDetail;
    readonly steps: readonly RunStep[];
    readonly items: readonly { readonly runId: string; readonly entry: RunLogEntry }[];
    readonly onStep: (step: string | undefined) => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const ran = steps.filter(
        ({ run, kind }) => run !== null && kind !== 'start' && kind !== 'done',
    );
    const loops = ticket.loops.reduce((sum, loop) => sum + loop.count, 0);
    const toolCalls = items.filter(({ entry }) => entry.kind === 'toolCall').length;
    const started = ticket.runStartedAt ?? ticket.createdAt;
    const end = ticket.finishedAt;
    const changes = ticket.repoChanges;
    const files = changes.reduce((sum, change) => sum + change.files, 0);
    const added = changes.reduce((sum, change) => sum + change.insertions, 0);
    const removed = changes.reduce((sum, change) => sum + change.deletions, 0);
    const commits = changes.reduce((sum, change) => sum + change.commits, 0);
    const pr =
        ticket.pullRequests.find(({ url, number }) => url !== null && number !== null) ?? null;
    const done = ticket.status === 'done';
    return (
        <section
            aria-labelledby="run-summary"
            className="flex flex-col rounded-box border border-line"
        >
            <header className="flex flex-wrap items-start justify-between gap-3 px-4.5 py-4">
                <div className="flex items-start gap-3">
                    <span
                        aria-hidden="true"
                        className={`grid size-9 flex-none place-items-center rounded-full ${done ? 'bg-ok-bg text-ok-text' : 'bg-muted-bg text-text-2'}`}
                    >
                        <CircleCheck className="size-5" />
                    </span>
                    <div>
                        <h3 id="run-summary" className="text-h3">
                            {t('runTab.summary.finished', {
                                number: ticket.runNumber,
                                status: t(`status.${ticket.status}`),
                            })}
                        </h3>
                        <p className="text-small text-text-2">
                            {[
                                end !== null
                                    ? `${clockOf(started, i18n.language)} – ${clockOf(end, i18n.language)}`
                                    : null,
                                durationBetween(started, end, Date.now(), i18n.language),
                                ticket.budgetUsd !== null
                                    ? t('runTab.summary.spentOf', {
                                          spent: usd(ticket.costUsd, i18n.language),
                                          budget: usd(ticket.budgetUsd, i18n.language),
                                      })
                                    : usd(ticket.costUsd, i18n.language),
                                t('runTab.summary.steps', { count: ran.length }),
                                loops > 0 ? t('runTab.summary.loops', { count: loops }) : null,
                                t('runTab.summary.toolCalls', { count: toolCalls }),
                            ]
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                    </div>
                </div>
                {pr !== null && pr.url !== null && (
                    <a
                        href={pr.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-small text-link underline underline-offset-3"
                    >
                        {t('runTab.summary.pr', { number: pr.number })}
                        <span className="sr-only"> {t('run.opensInNewTab')}</span>
                    </a>
                )}
            </header>
            <div className="overflow-x-auto">
                <table className="w-full text-small">
                    <thead>
                        <tr className="border-y border-line bg-surface text-left text-muted-foreground">
                            <th scope="col" className="px-4.5 py-2 font-medium">
                                {t('runTab.summary.step')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-medium">
                                {t('runTab.summary.by')}
                            </th>
                            <th scope="col" className="px-3 py-2 text-right font-medium">
                                {t('runTab.summary.time')}
                            </th>
                            <th scope="col" className="px-3 py-2 text-right font-medium">
                                {t('runTab.summary.cost')}
                            </th>
                            <th scope="col" className="px-4.5 py-2 font-medium">
                                {t('runTab.summary.output')}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {ran.map((step) => {
                            const run = step.run;
                            if (run === null) return null;
                            const output = step.node?.outputs.find(({ key }) => key === run.output);
                            const tone = step.wentBack
                                ? 'warn'
                                : output?.tone === 'failed' || run.status !== 'passed'
                                  ? 'err'
                                  : 'ok';
                            const label =
                                output?.label ??
                                (run.output !== null ? run.output : t(`run.status.${run.status}`));
                            return (
                                <tr key={step.key} className="border-b border-line last:border-b-0">
                                    <th scope="row" className="px-4.5 py-2 text-left font-normal">
                                        <button
                                            type="button"
                                            onClick={() => onStep(step.key)}
                                            className="flex items-center gap-2 text-left hover:underline"
                                        >
                                            <StepMark step={step} small />
                                            {step.title}
                                            {hasTries(ticket, step.nodeId) && step.attempt > 1
                                                ? ` · ${t('run.try', { count: step.attempt })}`
                                                : ''}
                                        </button>
                                    </th>
                                    <td className="px-3 py-2 text-text-2">
                                        {step.node?.agentName ??
                                            (step.node?.blockKind
                                                ? t(`runTab.blockKind.${step.node.blockKind}`)
                                                : '')}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums">
                                        {durationBetween(
                                            run.startedAt,
                                            run.finishedAt,
                                            Date.now(),
                                            i18n.language,
                                        )}
                                    </td>
                                    <td className="px-3 py-2 text-right tabular-nums">
                                        {run.costUsd !== null
                                            ? usd(run.costUsd, i18n.language)
                                            : '—'}
                                    </td>
                                    <td className="px-4.5 py-2">
                                        <Badge variant={tone}>{label}</Badge>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4.5 py-3">
                <p className="flex items-center gap-1.5 text-small text-text-2">
                    <GitBranch aria-hidden="true" className="size-3.5" />
                    <span className="font-mono text-mono-sm">{ticket.branch}</span>
                    {files > 0 && (
                        <>
                            {' · '}
                            {t('runTab.summary.files', { count: files })}
                            <span className="text-ok-text">+{added}</span>
                            <span className="text-err-text">−{removed}</span>
                        </>
                    )}
                    {commits > 0 && <> · {t('runTab.summary.commits', { count: commits })}</>}
                </p>
                <Button type="button" variant="secondary" onClick={() => onStep(ALL_STEPS)}>
                    <ListTree aria-hidden="true" />
                    {t('runTab.summary.openLog')}
                </Button>
            </footer>
        </section>
    );
}

/** Before the run starts: no log yet, so the tab says what it waits for. */
function NotStarted({
    workspaceId,
    ticket,
    workerName,
    workerOnline,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly workerName: string | null;
    readonly workerOnline: boolean;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const pipeline =
        ticket.pipelineName !== null
            ? t('details.pipelineVersion', {
                  name: ticket.pipelineName,
                  version: ticket.pipelineVersion,
              })
            : t('runTab.empty.thePipeline');
    return (
        <section className="flex flex-col items-center gap-3 rounded-box border border-dashed border-line-3 px-6 py-14 text-center">
            <span
                aria-hidden="true"
                className="grid size-10 place-items-center rounded-box bg-muted-bg text-text-2"
            >
                <Hourglass className="size-5" />
            </span>
            <h3 className="text-h3">{t('runTab.empty.heading')}</h3>
            <p className="max-w-lg text-text-2">
                {ticket.status === 'draft'
                    ? t('runTab.empty.draft', { pipeline })
                    : t('runTab.empty.queued', { pipeline })}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
                {ticket.status === 'draft' && (
                    <StartTicketButton
                        workspaceId={workspaceId}
                        projectId={ticket.projectId}
                        number={ticket.number}
                        ticketKey={ticket.key}
                    />
                )}
                {ticket.pipelineId !== null && (
                    <Button asChild variant="secondary">
                        <Link
                            to="/projects/$projectId/pipelines/$pipelineId"
                            params={{ projectId: ticket.projectId, pipelineId: ticket.pipelineId }}
                        >
                            <Workflow aria-hidden="true" />
                            {t('runTab.empty.viewPipeline')}
                        </Link>
                    </Button>
                )}
            </div>
            {workerName !== null && (
                <p className="flex items-center gap-1.5 text-small text-muted-foreground">
                    <span
                        aria-hidden="true"
                        className={`size-2 rounded-full ${workerOnline ? 'bg-ok' : 'border border-line-3'}`}
                    />
                    <span className="font-mono text-mono-sm">{workerName}</span>
                    {t(
                        workerOnline
                            ? 'runTab.header.worker.online'
                            : 'runTab.header.worker.offline',
                    )}
                </p>
            )}
        </section>
    );
}
