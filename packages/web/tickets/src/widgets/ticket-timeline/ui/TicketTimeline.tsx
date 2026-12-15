import { useQuery } from '@tanstack/react-query';
import {
    PERSON_ANSWERED_BY_FIELD,
    PERSON_BUILT_IN_FIELDS,
    PERSON_NOTE_FIELD,
    type NodeRunStatus,
    type NodeRunView,
    type RunEvent,
    type TicketDetail,
    type WaitState,
} from '@landed/contracts';
import { enter, useArrivals, useChanged } from '@landed/design-system';
import { TranslatedMarkdown, useApiClient } from '@landed/web-shell';
import {
    BookOpen,
    ScrollText,
    PlugZap,
    Check,
    ChevronRight,
    Clock,
    ExternalLink,
    Flag,
    Hourglass,
    Loader,
    RotateCcw,
    ShieldAlert,
    Square,
    Undo2,
    UserRound,
    X,
    NotebookPen,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { inboxQueries } from '../../../entities/inbox';
import { runAgentOf } from '../../../entities/ticket';
import { AnswerQuestion } from '../../../features/answer-question';
import { ResolveStuck } from '../../../features/resolve-stuck';
import { RestartStepButton, restartableRun } from '../../../features/rerun-step';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataText } from '../../../shared/lib/data-text';
import { durationBetween, relativeTime, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';
import { NodeKindIcon } from '../../../shared/ui/NodeKindIcon';
import { SaveRunAsMemory } from './SaveRunAsMemory';
import { LOG_BLOCK } from '../../../shared/ui/text-styles';

/** Each run status's word colour and the small mark on the block's tile. */
const LOOK: Record<
    NodeRunStatus,
    { readonly text: string; readonly mark: string; readonly icon: LucideIcon }
> = {
    queued: { text: 'text-muted-foreground', mark: 'bg-muted-foreground', icon: Clock },
    running: { text: 'text-info-text', mark: 'bg-info-text', icon: Loader },
    waiting: { text: 'text-warn-text', mark: 'bg-warn-text', icon: UserRound },
    passed: { text: 'text-ok-text', mark: 'bg-ok-text', icon: Check },
    failed: { text: 'text-err-text', mark: 'bg-err-text', icon: X },
    stuck: { text: 'text-err-text', mark: 'bg-err-text', icon: X },
    stopped: { text: 'text-muted-foreground', mark: 'bg-muted-foreground', icon: Square },
};

export interface TicketTimelineProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** An earlier run's blocks instead of the current run's; shown as they ended. */
    readonly runs?: readonly NodeRunView[];
    /** The list's name; "Timeline" by default. */
    readonly label?: string;
}

/** One entry of the timeline: a block's run, or a flow's run with the runs inside it. */
type Entry =
    | { readonly kind: 'run'; readonly run: NodeRunView }
    | {
          readonly kind: 'flow';
          readonly run: NodeRunView;
          readonly entries: readonly Entry[];
      };

/**
 * The runs in order, each flow's run holding the runs inside it (`<flow>/<block>`, and a
 * nested flow's inside that), without the flow's own Input and Output steps.
 */
function entriesOf(runs: readonly NodeRunView[]): Entry[] {
    const entries: Entry[] = [];
    let index = 0;
    while (index < runs.length) {
        const run = runs[index];
        index += 1;
        if (run === undefined) continue;
        const prefix = `${run.nodeId}/`;
        const inner: NodeRunView[] = [];
        while (index < runs.length && runs[index]?.nodeId.startsWith(prefix)) {
            const one = runs[index];
            if (one !== undefined) inner.push(one);
            index += 1;
        }
        if (inner.length === 0) {
            entries.push({ kind: 'run', run });
        } else {
            entries.push({
                kind: 'flow',
                run,
                entries: entriesOf(
                    inner.filter(({ kind }) => kind !== 'input' && kind !== 'output'),
                ),
            });
        }
    }
    return entries;
}

/**
 * The ticket's timeline: every run of a block, in the order they started — the block's title,
 * kind and status, how long it took and which try it was, who decided, the output it chose
 * with its data, what it cost and how many turns, what went wrong and the last lines of its
 * log. A flow's runs are grouped under its heading, which opens and closes them. The run that
 * waits on a person holds the answer or the decision, in place.
 */
export function TicketTimeline({ workspaceId, ticket, runs, label }: TicketTimelineProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const entries = entriesOf((runs ?? ticket.runs).filter(({ kind }) => kind !== 'start'));
    return (
        <EntryList
            label={label ?? t('ticket.timeline')}
            workspaceId={workspaceId}
            ticket={ticket}
            entries={entries}
        />
    );
}

function EntryList({
    label,
    workspaceId,
    ticket,
    entries,
}: {
    readonly label: string;
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly entries: readonly Entry[];
}) {
    // A run that starts while the ticket is open slides in; the ones it opened with do not.
    const isNew = useArrivals(
        entries.map(({ run }) => run.id),
        { scope: ticket.id },
    );
    return (
        <ol aria-label={label} className="flex flex-col gap-3">
            {entries.map((entry, index) =>
                entry.kind === 'run' ? (
                    [
                        entry.run.rerun?.kind === 'runFrom' ? (
                            <JumpMarker key={`jump:${entry.run.id}`} run={entry.run} />
                        ) : null,
                        <RunItem
                            key={entry.run.id}
                            workspaceId={workspaceId}
                            ticket={ticket}
                            run={entry.run}
                            last={index === entries.length - 1}
                            entering={isNew(entry.run.id)}
                        />,
                    ]
                ) : (
                    <FlowItem
                        key={entry.run.id}
                        workspaceId={workspaceId}
                        ticket={ticket}
                        run={entry.run}
                        entries={entry.entries}
                        entering={isNew(entry.run.id)}
                    />
                ),
            )}
        </ol>
    );
}

/** "Ran again from <block> by <name>": a person moved the ticket back to this run's block. */
function JumpMarker({ run }: { readonly run: NodeRunView }) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    if (run.rerun === null) return null;
    return (
        <li className="flex items-center gap-2 rounded-box border border-dashed border-info-line bg-info-bg/50 px-3.5 py-2 text-small text-info-text">
            <Undo2 aria-hidden="true" className="size-4 flex-none" />
            <span className="flex-1">
                {t('rerun.jump', { step: run.title, name: run.rerun.by })}
            </span>
            <span className="text-muted-foreground">
                {relativeTime(run.rerun.at, now, i18n.language)}
            </span>
        </li>
    );
}

/**
 * A flow's run: "Flow · <title>", its status and the output it finished with, then the runs
 * inside it, which the heading opens and closes.
 */
function FlowItem({
    workspaceId,
    ticket,
    run,
    entries,
    entering,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly run: NodeRunView;
    readonly entries: readonly Entry[];
    readonly entering: boolean;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const look = LOOK[run.status];
    const node = ticket.nodes.find(({ id }) => id === run.nodeId);
    const output = node?.outputs.find(({ key }) => key === run.output);
    return (
        <li
            data-node-id={run.nodeId}
            {...enter(entering)}
            className="scroll-mt-20 rounded-box border border-dashed border-line-3 bg-surface/60 transition-[box-shadow] duration-300 data-[flash=true]:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_25%,transparent)]"
        >
            <details open className="group">
                <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-box px-3.5 py-2.5 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                    <ChevronRight
                        aria-hidden="true"
                        className="size-4 flex-none text-muted-foreground transition-transform group-open:rotate-90"
                    />
                    <NodeKindIcon kind="block" blockKind="subpipeline" size="sm" />
                    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
                        <span className="text-[0.625rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                            {t('run.flow')}
                        </span>
                        <span className="font-semibold">{run.title}</span>
                        <span className={`text-small font-medium ${look.text}`}>
                            {t(`run.status.${run.status}`)}
                        </span>
                        {output && (
                            <span className="text-small text-text-2">
                                {t('run.flowOutput', { output: output.label })}
                            </span>
                        )}
                    </span>
                    <span className="flex-none text-small text-muted-foreground">
                        {t('run.flowSteps', { count: entries.length })}
                    </span>
                </summary>
                <div className="px-3.5 pt-1 pb-3.5">
                    <EntryList
                        label={t('run.flowRuns', { name: run.title })}
                        workspaceId={workspaceId}
                        ticket={ticket}
                        entries={entries}
                    />
                </div>
            </details>
        </li>
    );
}

function RunItem({
    workspaceId,
    ticket,
    run,
    last,
    entering,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly run: NodeRunView;
    readonly last: boolean;
    readonly entering: boolean;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow(1_000);
    const node = ticket.nodes.find(({ id }) => id === run.nodeId);
    const look = LOOK[run.status];
    const waiting = run.kind === 'wait' && run.status === 'waiting' ? run.wait : null;
    const Mark = waiting !== null ? Hourglass : look.icon;
    const statusChanged = useChanged(run.status);
    const output = node?.outputs.find(({ key }) => key === run.output);
    const openItemId =
        run.inboxItemId !== null && ticket.openInboxItemIds.includes(run.inboxItemId)
            ? run.inboxItemId
            : null;
    const needsPerson = openItemId !== null;
    const live = run.status === 'running' || run.status === 'queued';
    // A person's answer: its comment and who answered show on their own, not as fields.
    const person = run.kind === 'person';
    const builtIn: ReadonlySet<string> = new Set(person ? PERSON_BUILT_IN_FIELDS : []);
    const data = Object.entries(run.data ?? {}).filter(([field]) => !builtIn.has(field));
    const noteValue = person ? run.data?.[PERSON_NOTE_FIELD] : undefined;
    const note = typeof noteValue === 'string' ? noteValue.trim() : '';
    const answeredByValue = person ? run.data?.[PERSON_ANSWERED_BY_FIELD] : undefined;
    const answeredBy =
        typeof answeredByValue === 'string' && answeredByValue !== ''
            ? answeredByValue
            : run.decidedBy;
    const agent = run.kind === 'agent' ? runAgentOf(ticket, run, node) : null;
    const restartable = restartableRun(ticket)?.id === run.id;
    const meta = [
        run.superseded ? t('rerun.superseded') : null,
        run.rerun?.kind === 'restart' ? t('rerun.restartedBy', { name: run.rerun.by }) : null,
        run.rerun != null && run.kind === 'agent'
            ? t(run.rerun.fresh ? 'rerun.newSession' : 'rerun.sameSession')
            : null,
        durationBetween(run.startedAt, run.finishedAt, now, i18n.language),
        run.attempt > 1 ||
        ticket.runs.some((other) => other.nodeId === run.nodeId && other.attempt > 1)
            ? t('run.try', { count: run.attempt })
            : null,
        run.decidedBy ? t('run.decidedBy', { name: run.decidedBy }) : null,
        agent !== null && agent.version !== null
            ? t('run.agentVersion', { name: agent.name, version: agent.version })
            : null,
        agent?.updatedFrom != null
            ? t('runTab.agent.updated', { from: agent.updatedFrom, to: agent.version })
            : null,
        agent?.removed ? t('runTab.agent.removed') : null,
        agent?.draft ? t('runTab.agent.draft') : null,
    ].filter((part): part is string => part !== null);

    return (
        <li
            id={`run-item-${run.id}`}
            data-node-id={run.nodeId}
            {...enter(entering)}
            className={`relative flex scroll-mt-20 gap-3.5 rounded-box transition-[box-shadow] duration-300 data-[flash=true]:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_25%,transparent)] ${run.superseded ? 'opacity-55' : ''}`}
        >
            {!last && (
                <span
                    aria-hidden="true"
                    className="absolute top-11 bottom-[-0.75rem] left-[1.0625rem] w-px bg-line-2"
                />
            )}
            <span className="relative mt-1 h-fit">
                <NodeKindIcon kind={run.kind} blockKind={node?.blockKind ?? null} />
                <span
                    aria-hidden="true"
                    className={`absolute -right-1.5 -bottom-1.5 flex size-4.5 items-center justify-center rounded-full border-2 border-background text-background transition-colors duration-300 ${look.mark}`}
                >
                    <Mark
                        key={run.status}
                        {...enter(statusChanged && run.status !== 'running', 'mark')}
                        {...(run.status === 'running' ? { 'data-slot': 'spinner' } : {})}
                        className={`size-2.5 ${run.status === 'running' ? 'animate-[landed-spin_1s_linear_infinite]' : ''}`}
                        strokeWidth={3}
                    />
                </span>
            </span>
            <article
                aria-labelledby={`run-${run.id}`}
                tabIndex={-1}
                className={`flex min-w-0 flex-1 flex-col gap-2.5 rounded-box border px-4.5 py-3.5 outline-none focus-visible:outline-2 focus-visible:outline-primary ${
                    needsPerson ? 'border-warn-line bg-warn-bg/40' : 'border-line bg-background'
                }`}
            >
                <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3
                        id={`run-${run.id}`}
                        className="flex flex-wrap items-baseline gap-x-2.5 text-h3"
                    >
                        {run.title}
                        <span className={`text-small font-medium ${look.text}`}>
                            {waiting !== null
                                ? t(`run.waitingOn.${waiting.mode}`)
                                : run.stoppedBy !== null
                                  ? run.stoppedBy.kind === 'restart'
                                      ? t('rerun.restartedBy', { name: run.stoppedBy.by })
                                      : t('rerun.stoppedByJump', { name: run.stoppedBy.by })
                                  : t(`run.status.${run.status}`)}
                        </span>
                        <span className="sr-only">{t(`kind.${run.kind}`)}</span>
                    </h3>
                    <span className="flex items-center gap-3">
                        <p className="text-small text-muted-foreground">{meta.join(' · ')}</p>
                        {run.kind === 'agent' && run.status === 'passed' && data.length > 0 && (
                            <SaveRunAsMemory workspaceId={workspaceId} ticket={ticket} run={run} />
                        )}
                        {restartable && (
                            <RestartStepButton
                                workspaceId={workspaceId}
                                ticket={ticket}
                                size="sm"
                            />
                        )}
                    </span>
                </header>
                {waiting !== null && <WaitLine wait={waiting} now={now} />}
                {run.rerun?.note && (
                    <figure className="flex flex-col gap-1.5">
                        <figcaption className="text-small text-text-2">
                            {t('rerun.noteBy', { name: run.rerun.by })}
                        </figcaption>
                        <blockquote className="rounded-box border-s-2 border-line-3 bg-surface px-3 py-2 whitespace-pre-wrap">
                            {run.rerun.note}
                        </blockquote>
                    </figure>
                )}
                {run.statusLine && live && (
                    <p className="text-text-2" aria-live="off">
                        {run.statusLine}
                    </p>
                )}
                {(output || run.output) && (
                    <p className="flex flex-wrap items-center gap-2 text-text-2">
                        {t('run.output')}
                        <span
                            className={`rounded-full border px-2 py-px text-small font-medium ${
                                output?.tone === 'failed'
                                    ? 'border-err-line bg-err-bg text-err-text'
                                    : output?.tone === 'passed'
                                      ? 'border-ok-line bg-ok-bg text-ok-text'
                                      : 'border-info-line bg-info-bg text-info-text'
                            }`}
                        >
                            {output?.label ?? run.output}
                        </span>
                    </p>
                )}
                {data.length > 0 && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                        {data.map(([field, value]) => (
                            <div key={field} className="contents">
                                <dt className="font-mono text-mono-sm text-muted-foreground">
                                    {field}
                                </dt>
                                <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">
                                    <DataValue field={field} value={value} />
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
                {note !== '' && (
                    <figure className="flex flex-col gap-1.5">
                        <figcaption className="text-small text-text-2">
                            {t('run.personNote', { name: answeredBy ?? '' })}
                        </figcaption>
                        <blockquote className="rounded-box border-s-2 border-line-3 bg-surface px-3 py-2">
                            <TranslatedMarkdown compact>{note}</TranslatedMarkdown>
                        </blockquote>
                    </figure>
                )}
                {run.events.length > 0 && <RunEvents events={run.events} />}
                {run.notes !== null && run.notes.trim() !== '' && (
                    <details className="group">
                        <summary className="cursor-pointer text-small text-link">
                            {t('run.notes')}
                        </summary>
                        <TranslatedMarkdown
                            compact
                            className="mt-2 rounded-box border border-line bg-surface px-3 py-2"
                        >
                            {run.notes}
                        </TranslatedMarkdown>
                    </details>
                )}
                {run.error && <p className="text-err-text">{run.error}</p>}
                {run.logTail.length > 0 && (
                    <details open={live || run.status === 'failed'} className="group">
                        <summary className="cursor-pointer text-small text-link">
                            {t('run.log', { count: run.logTail.length })}
                        </summary>
                        <pre className={`${LOG_BLOCK} mt-2`}>{run.logTail.join('\n')}</pre>
                    </details>
                )}
                {(run.costUsd !== null || run.turns !== null) && (
                    <p className="text-small text-muted-foreground">
                        {[
                            run.costUsd !== null ? usd(run.costUsd, i18n.language) : null,
                            run.turns !== null ? t('run.turns', { count: run.turns }) : null,
                        ]
                            .filter((part) => part !== null)
                            .join(' · ')}
                    </p>
                )}
                {openItemId !== null && <OpenItem workspaceId={workspaceId} itemId={openItemId} />}
            </article>
        </li>
    );
}

/**
 * What a Wait block waits on now: "Waiting for CI on web, api (2 of 3 runs done)", that polls
 * are paused while the worker is offline, a webhook's call, or a timer's end; and when it
 * times out.
 */
function WaitLine({ wait, now }: { readonly wait: WaitState; readonly now: number }) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const repos = [...new Set(wait.targets.map(({ repo }) => repo))].join(', ');
    const done = wait.runs.filter(({ status }) => status === 'completed').length;
    const deadline = relativeTime(wait.deadlineAt, now, i18n.language);
    const line =
        wait.mode === 'ci'
            ? wait.runs.length === 0
                ? t('run.wait.ciNoRuns', { repos })
                : t('run.wait.ci', { repos, done, count: wait.runs.length })
            : wait.mode === 'webhook'
              ? t('run.wait.webhook')
              : t('run.wait.timer', { at: deadline });
    return (
        <div className="flex flex-col gap-1">
            <p className="flex items-center gap-1.5 text-text-2">
                <Hourglass aria-hidden="true" className="size-3.5 flex-none text-warn-text" />
                {line}
            </p>
            {wait.workerOffline && (
                <p className="text-small font-medium text-warn-text">{t('run.wait.offline')}</p>
            )}
            {wait.lastError !== null && (
                <p className="text-small text-err-text">
                    {t('run.wait.error', { message: wait.lastError })}
                </p>
            )}
            {wait.mode !== 'timer' && (
                <p className="text-small text-muted-foreground">
                    {t('run.wait.timeout', { at: deadline })}
                </p>
            )}
        </div>
    );
}

/** A record's text field, or `''`. */
const textField = (value: unknown, key: string): string => {
    if (typeof value !== 'object' || value === null) return '';
    const field = (value as Record<string, unknown>)[key];
    return typeof field === 'string' || typeof field === 'number' ? String(field) : '';
};

/** The fields of Push & PR and Wait outputs that are lists of repositories' things. */
const LINKED_FIELDS: ReadonlySet<string> = new Set(['prs', 'branches', 'runs', 'failedJobs']);

/**
 * An output's field as a person reads it: pull requests, CI runs and failed jobs as links,
 * a log as a log, anything else as text.
 */
function DataValue({ field, value }: { readonly field: string; readonly value: unknown }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (field === 'log' && typeof value === 'string' && value.includes('\n')) {
        return (
            <details className="group">
                <summary className="cursor-pointer text-small text-link">
                    {t('run.ciLog', { count: value.split('\n').length })}
                </summary>
                <pre className={`${LOG_BLOCK} mt-2`}>{value}</pre>
            </details>
        );
    }
    const linked =
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((item) => textField(item, 'url') !== '' || textField(item, 'repo') !== '');
    if (typeof value === 'string' && !LINKED_FIELDS.has(field)) {
        return <TranslatedMarkdown compact>{value}</TranslatedMarkdown>;
    }
    if (!linked || !LINKED_FIELDS.has(field)) {
        return <span className="whitespace-pre-wrap">{dataText(value)}</span>;
    }
    return (
        <ul className="flex flex-col gap-1">
            {value.map((item, index) => {
                const url = textField(item, 'url');
                const repo = textField(item, 'repo');
                const label =
                    field === 'prs'
                        ? textField(item, 'number') !== ''
                            ? t('run.pr', { repo, number: textField(item, 'number') })
                            : t('run.pushedBranch', { repo, branch: textField(item, 'branch') })
                        : field === 'branches'
                          ? `${repo} · ${textField(item, 'branch')} → ${textField(item, 'remote')}`
                          : field === 'runs'
                            ? `${repo} · ${textField(item, 'name')}`
                            : `${repo} · ${textField(item, 'workflow')} · ${textField(item, 'job')}`;
                const conclusion = field === 'runs' ? textField(item, 'conclusion') : '';
                return (
                    <li key={index} className="flex flex-wrap items-center gap-x-2">
                        {url.startsWith('https://') ? (
                            <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-link underline-offset-2 hover:underline"
                            >
                                {label}
                                <ExternalLink aria-hidden="true" className="size-3" />
                                <span className="sr-only">{t('run.opensInNewTab')}</span>
                            </a>
                        ) : (
                            <span>{label}</span>
                        )}
                        {conclusion !== '' && (
                            <span
                                className={`text-small ${conclusion === 'success' ? 'text-ok-text' : 'text-err-text'}`}
                            >
                                {conclusion}
                            </span>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * What happened inside an agent's run, in order: each milestone it reported with its fields
 * and the rule's block and output ("Milestone: Found suspect commit · sha=abc123 → Deploys for
 * commit → 200"), checks that failed before the hand-off, and runs that went on in the same
 * session or started again with notes.
 */
function RunEvents({ events }: { readonly events: readonly RunEvent[] }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <ul aria-label={t('run.events')} className="flex flex-col gap-1.5">
            {events.map((event, index) => (
                <li key={index} className="flex items-start gap-2 text-text-2">
                    <EventIcon event={event} />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{eventText(event, t)}</span>
                </li>
            ))}
        </ul>
    );
}

function EventIcon({ event }: { readonly event: RunEvent }) {
    const className = 'mt-0.5 size-4 flex-none';
    switch (event.type) {
        case 'milestone':
            return <Flag aria-hidden="true" className={`${className} text-mod-text`} />;
        case 'checkFailed':
            return <ShieldAlert aria-hidden="true" className={`${className} text-err-text`} />;
        case 'resumed':
        case 'resumeFallback':
            return <RotateCcw aria-hidden="true" className={`${className} text-info-text`} />;
        case 'skills':
            return <BookOpen aria-hidden="true" className={`${className} text-warn-text`} />;
        case 'instructions':
            return <ScrollText aria-hidden="true" className={`${className} text-ok-text`} />;
        case 'mcpServers':
            return <PlugZap aria-hidden="true" className={`${className} text-info-text`} />;
        case 'ticketUpdated':
            return <NotebookPen aria-hidden="true" className={`${className} text-link`} />;
    }
}

function eventText(event: RunEvent, t: TFunction<typeof TICKETS_NAMESPACE>): string {
    switch (event.type) {
        case 'milestone': {
            const parts = [
                t('run.event.milestone', { label: event.label }),
                ...Object.entries(event.data).map(([name, value]) => `${name}=${value}`),
            ];
            const head = parts.join(' · ');
            if (event.rule === null) return head;
            const runs =
                event.rule.runs > 1 ? ` ${t('run.event.runs', { count: event.rule.runs })}` : '';
            return `${head} → ${event.rule.blockName} → ${event.rule.outputLabel}${runs}`;
        }
        case 'checkFailed':
            return t(event.retried ? 'run.event.checkRetried' : 'run.event.checkGaveUp', {
                count: event.tryNumber,
                message: event.message,
            });
        case 'resumed':
            return t('run.event.resumed');
        case 'resumeFallback':
            return t('run.event.resumeFallback', { message: event.message });
        case 'skills': {
            const list = event.skills
                .map(({ name, repositoryKey, branch, worker, missing }) =>
                    worker !== null
                        ? t(missing ? 'run.event.skillMachineMissing' : 'run.event.skillMachine', {
                              name,
                              worker,
                          })
                        : repositoryKey === null
                          ? t('run.event.skillLanded', { name })
                          : t(missing ? 'run.event.skillMissing' : 'run.event.skillRepo', {
                                name,
                                repository: repositoryKey,
                                branch: branch ?? '',
                            }),
                )
                .join(', ');
            const text = t('run.event.skills', { list: list || t('run.event.skillsNone') });
            return event.repositorySkills ? `${text} ${t('run.event.repositorySkills')}` : text;
        }
        case 'instructions': {
            const list = event.instructions
                .map(({ name, repositoryKey, branch, missing }) =>
                    repositoryKey === null
                        ? t('run.event.instructionLanded', { name })
                        : t(
                              missing
                                  ? 'run.event.instructionMissing'
                                  : 'run.event.instructionRepo',
                              {
                                  name,
                                  repository: repositoryKey,
                                  branch: branch ?? '',
                              },
                          ),
                )
                .join(', ');
            return t('run.event.instructions', { list });
        }
        case 'mcpServers':
            return t('run.event.mcpServers', {
                list: event.servers
                    .map(({ name: server, mode, toolCount, tools, worker }) => {
                        // A server from a worker's own Claude Code config: "playwright (worker)".
                        const name = worker
                            ? t('run.event.mcpServerWorker', { name: server })
                            : server;
                        return mode === 'all' && toolCount === null
                            ? t('run.event.mcpServerAll', { name })
                            : t('run.event.mcpServerTools', {
                                  name,
                                  count: toolCount ?? tools.length,
                              });
                    })
                    .join(', '),
            });
        case 'ticketUpdated':
            return t('run.event.ticketUpdated', {
                agent: event.agentName,
                changes: event.changes.join('; '),
            });
    }
}

/** The question or the decision a run waits on, to answer here. */
function OpenItem({
    workspaceId,
    itemId,
}: {
    readonly workspaceId: string;
    readonly itemId: string;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const item = useQuery(inboxQueries.detail(api, workspaceId, itemId));
    if (!item.data || item.data.state !== 'open') return null;
    return (
        <div className="mt-1 flex flex-col gap-3 border-t border-warn-line pt-3.5">
            {item.data.type === 'question' ? (
                <>
                    {item.data.question && (
                        <div className="flex flex-col gap-1">
                            <p className="text-small text-text-2">
                                {item.data.source === 'agent'
                                    ? t('question.agentAsks', {
                                          agent: item.data.agentName ?? item.data.nodeTitle,
                                      })
                                    : item.data.who
                                      ? t('question.forWho', { who: item.data.who })
                                      : t('question.asks')}
                            </p>
                            <TranslatedMarkdown>{item.data.question}</TranslatedMarkdown>
                        </div>
                    )}
                    <AnswerQuestion workspaceId={workspaceId} item={item.data} />
                </>
            ) : (
                <ResolveStuck workspaceId={workspaceId} item={item.data} />
            )}
        </div>
    );
}
