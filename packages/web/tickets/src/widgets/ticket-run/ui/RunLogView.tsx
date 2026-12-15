import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RunLogItem, TicketDetail, TicketNodeOutput } from '@landed/contracts';
import { Button, Input, Spinner, useArrivals } from '@landed/design-system';
import { TranslatedMarkdown, useApiClient } from '@landed/web-shell';
import { ArrowDown, Lock, Pause, Repeat, Search, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { inboxQueries } from '../../../entities/inbox';
import { AnswerQuestion } from '../../../features/answer-question';
import { ResolveStuck } from '../../../features/resolve-stuck';
import { SubTicketsWait } from './SubTicketsWait';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';
import {
    atOf,
    clockOf,
    countsOf,
    isErrorRow,
    LOG_FILTERS,
    rowHasEntry,
    rowMatches,
    rowPasses,
    rowsOf,
    type LogFilter,
    type LogRow,
} from '../model/log';
import { ALL_STEPS, hasTries, loopAfter, type RunStep } from '../model/steps';
import { LogRowView, Row } from './LogRows';
import { StepMark } from './StepList';

/** How close to the bottom counts as "at the end", in pixels. */
const AT_END_PX = 48;

export interface RunLogViewProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly steps: readonly RunStep[];
    /** A step's key, or `ALL_STEPS`. */
    readonly selected: string;
    readonly items: readonly RunLogItem[];
    /** Whether the log was read to its end once: the rows after that slide in as they come. */
    readonly loaded?: boolean;
    readonly workerName: string | null;
    /** Whether new entries may still come (the ticket runs). */
    readonly live: boolean;
    /** An entry to scroll to and mark (a link from an Ask AI answer). */
    readonly entry?: number | undefined;
    readonly onSelect: (key: string) => void;
}

/**
 * The log of one step, or of every step with sticky step headers: what the agent wrote, its
 * tool calls (open to their results), events, scripts and the output. Filter chips, a search
 * (`/`), and while it runs it follows the end; scrolled up it pauses and offers "Jump to now".
 */
export function RunLogView({
    workspaceId,
    ticket,
    steps,
    selected,
    items,
    loaded = true,
    workerName,
    live,
    entry,
    onSelect,
}: RunLogViewProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow(1_000);
    const [filters, setFilters] = useState<ReadonlySet<LogFilter>>(new Set());
    const [search, setSearch] = useState('');
    const searchRef = useRef<HTMLInputElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    // A finished run opens at its start; a live one follows its end.
    const [following, setFollowing] = useState(live);
    const [seen, setSeen] = useState(0);

    const all = selected === ALL_STEPS;
    // Kept while the steps and the choice stay, so the rows below are made once, not on
    // every tick of the clock.
    const shown = useMemo(
        () =>
            all
                ? steps.filter(({ run }) => run !== null)
                : steps.filter(({ key }) => key === selected),
        [all, steps, selected],
    );
    const step = all ? undefined : shown[0];
    const byRun = useMemo(() => {
        const map = new Map<string, RunLogItem[]>();
        for (const item of items) {
            const list = map.get(item.runId);
            if (list) list.push(item);
            else map.set(item.runId, [item]);
        }
        return map;
    }, [items]);
    const rowsByStep = useMemo(
        () =>
            new Map(
                shown.map((one) => [
                    one.key,
                    rowsOf(one.run === null ? [] : (byRun.get(one.run.id) ?? [])),
                ]),
            ),
        [shown, byRun],
    );
    const allRows = [...rowsByStep.values()].flat();
    const counts = countsOf(allRows);
    const total = allRows.length;
    const running = step?.run?.status === 'running' || step?.run?.status === 'queued';

    // "/" finds in the log, unless the reader is typing somewhere.
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"], .cm-editor')) {
                return;
            }
            event.preventDefault();
            searchRef.current?.focus();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Following: new rows scroll into view; paused: they are counted for "Jump to now".
    useLayoutEffect(() => {
        const element = scroller.current;
        if (element === null) return;
        if (following) {
            element.scrollTop = element.scrollHeight;
            setSeen(total);
        }
    }, [total, following, selected]);
    useEffect(() => {
        setFollowing(live);
        if (!live && scroller.current) scroller.current.scrollTop = 0;
    }, [selected, live]);

    // A link named an entry: once its row is shown, it scrolls into view (and stops following).
    const shownEntry = useRef<number | null>(null);
    useEffect(() => {
        if (entry === undefined || shownEntry.current === entry) return;
        const element = scroller.current?.querySelector<HTMLElement>('li[aria-current="true"]');
        if (element == null) return;
        shownEntry.current = entry;
        setFollowing(false);
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        element.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }, [entry, total, selected]);

    const onScroll = () => {
        const element = scroller.current;
        if (element === null) return;
        const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < AT_END_PX;
        if (atEnd !== following) setFollowing(atEnd);
    };
    const jump = () => {
        setFollowing(true);
        const element = scroller.current;
        if (element) element.scrollTop = element.scrollHeight;
    };
    const fresh = live ? Math.max(0, total - seen) : 0;
    const toggle = (filter: LogFilter) =>
        setFilters((previous) => {
            const next = new Set(previous);
            if (next.has(filter)) next.delete(filter);
            else next.add(filter);
            return next;
        });
    const visible = (row: LogRow) =>
        row.type === 'start' || (rowPasses(row, filters) && rowMatches(row, search));
    const narrowed = filters.size > 0 || search.trim() !== '';

    return (
        <section
            aria-label={t('runTab.log.label')}
            className="relative flex min-w-0 flex-col rounded-box border border-line bg-background"
        >
            {step !== undefined && <StepHeader ticket={ticket} step={step} now={now} />}
            <div className="flex flex-col gap-2 border-b border-line px-4 py-2.5">
                <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label={t('runTab.log.filters')}
                >
                    {LOG_FILTERS.map((filter) => (
                        <button
                            key={filter}
                            type="button"
                            aria-pressed={filters.has(filter)}
                            onClick={() => toggle(filter)}
                            className={`rounded-full border px-2.5 py-0.5 text-small transition-colors ${
                                filter === 'errors'
                                    ? 'border-err-line text-err-text aria-pressed:bg-err-bg'
                                    : 'border-info-line text-info-text aria-pressed:bg-info-bg'
                            }`}
                        >
                            {t(`runTab.log.filter.${filter}`)}{' '}
                            <span className="tabular-nums opacity-70">{counts[filter]}</span>
                        </button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-40 flex-1">
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            ref={searchRef}
                            type="search"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Escape') {
                                    setSearch('');
                                    event.currentTarget.blur();
                                }
                            }}
                            placeholder={t('runTab.log.search')}
                            aria-label={t('runTab.log.searchLabel')}
                            className="h-8 pr-7 pl-8 text-small"
                        />
                        <kbd
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-[4px] border border-line px-1 font-mono text-[0.6875rem] text-muted-foreground"
                        >
                            /
                        </kbd>
                    </div>
                    {live && (step === undefined || running) ? (
                        following ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-ok-line bg-ok-bg px-2.5 py-0.5 text-small text-ok-text">
                                <span aria-hidden="true" className="size-1.5 rounded-full bg-ok" />
                                {t('runTab.log.following')}
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-warn-line bg-warn-bg px-2.5 py-0.5 text-small text-warn-text">
                                <Pause aria-hidden="true" className="size-3" />
                                {t('runTab.log.paused')}
                            </span>
                        )
                    ) : step?.run?.finishedAt ? (
                        <span className="text-small text-muted-foreground">
                            {t('runTab.log.finished')}
                        </span>
                    ) : null}
                </div>
            </div>
            <div
                ref={scroller}
                onScroll={onScroll}
                onKeyDown={(event) => {
                    if (event.key === 'End') jump();
                }}
                // The log is a region the keyboard can scroll.
                tabIndex={0}
                aria-label={t('runTab.log.entries')}
                className="relative max-h-[calc(100dvh-13rem)] min-h-72 overflow-y-auto px-4 py-3 focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                {shown.length === 0 && (
                    <p className="text-small text-muted-foreground">{t('runTab.log.nothing')}</p>
                )}
                {shown.map((one) => (
                    <StepLog
                        key={one.key}
                        workspaceId={workspaceId}
                        ticket={ticket}
                        step={one}
                        rows={rowsByStep.get(one.key) ?? []}
                        loaded={loaded}
                        all={all}
                        narrowed={narrowed}
                        visible={visible}
                        workerName={workerName}
                        now={now}
                        entry={entry}
                        onSelect={onSelect}
                    />
                ))}
            </div>
            {!following && fresh > 0 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center">
                    <Button
                        type="button"
                        size="sm"
                        onClick={jump}
                        className="pointer-events-auto rounded-full shadow-md"
                    >
                        <ArrowDown aria-hidden="true" />
                        {t('runTab.log.jump')}
                        <span className="rounded-full bg-white/20 px-1.5 text-[0.75rem]">
                            {t('runTab.log.new', { count: fresh })}
                        </span>
                    </Button>
                </div>
            )}
            {!following && fresh === 0 && live && (
                <div className="pointer-events-none absolute inset-x-0 bottom-16 flex justify-center">
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={jump}
                        className="pointer-events-auto rounded-full shadow-md"
                    >
                        <ArrowDown aria-hidden="true" />
                        {t('runTab.log.jump')}
                    </Button>
                </div>
            )}
            <p className="flex items-start gap-2 border-t border-line px-4 py-2.5 text-small text-muted-foreground">
                <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                {t('runTab.log.smallPrint')}
            </p>
            <p className="sr-only" aria-live="polite">
                {!following && fresh > 0 ? t('runTab.log.new', { count: fresh }) : ''}
            </p>
        </section>
    );
}

/** The step's title, who ran it and when, its time and cost. */
function StepHeader({
    ticket,
    step,
    now,
}: {
    readonly ticket: TicketDetail;
    readonly step: RunStep;
    readonly now: number;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const run = step.run;
    const node = step.node;
    const parts = [
        node?.agentName ?? (node?.blockKind ? t(`runTab.blockKind.${node.blockKind}`) : null),
        run === null
            ? t('runTab.steps.notStarted')
            : run.finishedAt === null
              ? t('runTab.log.startedAt', { time: clockOf(run.startedAt, i18n.language) })
              : `${clockOf(run.startedAt, i18n.language)} – ${clockOf(run.finishedAt, i18n.language)}`,
        run !== null && run.turns !== null ? t('run.turns', { count: run.turns }) : null,
    ].filter((part): part is string => part !== null);
    return (
        <header className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
            <div className="flex min-w-0 items-start gap-2.5">
                <StepMark step={step} />
                <div className="min-w-0">
                    <h3 className="text-h4 font-semibold">
                        {step.title}
                        {hasTries(ticket, step.nodeId) && step.attempt > 1
                            ? ` · ${t('run.try', { count: step.attempt })}`
                            : ''}
                    </h3>
                    <p className="text-small text-muted-foreground">{parts.join(' · ')}</p>
                </div>
            </div>
            {run !== null && (
                <p className="shrink-0 text-small text-muted-foreground tabular-nums">
                    {[
                        durationBetween(run.startedAt, run.finishedAt, now, i18n.language),
                        run.costUsd !== null ? usd(run.costUsd, i18n.language) : null,
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </p>
            )}
        </header>
    );
}

/** The key rows of a finished step in the continuous log: events, errors and its output. */
const isKeyRow = (row: LogRow) =>
    row.type === 'result' || row.type === 'event' || row.type === 'cut' || isErrorRow(row);

/** One step's rows, with its header in the continuous log. */
function StepLog({
    workspaceId,
    ticket,
    step,
    rows,
    loaded,
    all,
    narrowed,
    visible,
    workerName,
    now,
    entry,
    onSelect,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly step: RunStep;
    readonly rows: readonly LogRow[];
    readonly loaded: boolean;
    readonly entry: number | undefined;
    readonly all: boolean;
    readonly narrowed: boolean;
    readonly visible: (row: LogRow) => boolean;
    readonly workerName: string | null;
    readonly now: number;
    readonly onSelect: (key: string) => void;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const [expanded, setExpanded] = useState(false);
    const isNew = useArrivals(
        rows.map(({ id }) => String(id)),
        { ready: loaded, scope: step.key },
    );
    const run = step.run;
    if (run === null) return null;
    const runningHere = run.status === 'running' || run.status === 'queued';
    const finished = run.finishedAt !== null;
    const linked = entry !== undefined && rows.some((row) => rowHasEntry(row, entry));
    const folded = all && finished && !expanded && !narrowed && !linked;
    const shown = rows.filter(
        (row) =>
            (visible(row) || (entry !== undefined && rowHasEntry(row, entry))) &&
            (!folded || isKeyRow(row)),
    );
    const hidden = folded ? rows.filter((row) => !isKeyRow(row) && row.type !== 'start').length : 0;
    const loop = finished ? loopAfter(ticket, run) : null;
    const openItem =
        run.inboxItemId !== null && ticket.openInboxItemIds.includes(run.inboxItemId)
            ? run.inboxItemId
            : null;
    return (
        <div className="flex flex-col gap-2 pb-3">
            {all && (
                <div className="sticky top-[-0.75rem] z-10 -mx-1 flex items-center justify-between gap-3 rounded-box border border-line bg-surface px-3 py-1.5 shadow-[0_1px_0_var(--background)]">
                    <button
                        type="button"
                        onClick={() => onSelect(step.key)}
                        className="flex min-w-0 items-center gap-2 text-left hover:underline"
                    >
                        <StepMark step={step} small />
                        <span className="text-small font-semibold">
                            {step.kind === 'start' ? t('runTab.steps.when') : step.title}
                            {hasTries(ticket, step.nodeId) && step.attempt > 1
                                ? ` · ${t('run.try', { count: step.attempt })}`
                                : ''}
                        </span>
                        <span className="truncate text-small text-muted-foreground">
                            {[step.node?.agentName, t(`run.status.${run.status}`)]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                    </button>
                    <span className="shrink-0 text-small text-muted-foreground tabular-nums">
                        {[
                            step.kind === 'start'
                                ? clockOf(run.startedAt, i18n.language)
                                : durationBetween(
                                      run.startedAt,
                                      run.finishedAt,
                                      now,
                                      i18n.language,
                                  ),
                            run.costUsd !== null ? usd(run.costUsd, i18n.language) : null,
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                </div>
            )}
            {step.kind === 'start' && (
                <p className="text-small text-text-2">
                    {t('runTab.steps.whenText', {
                        name: ticket.runStartedBy ?? ticket.createdByName,
                    })}
                </p>
            )}
            {run.jobId === null && step.kind !== 'start' && step.kind !== 'done' && !all && (
                <p className="text-small text-muted-foreground">{t('runTab.log.noJob')}</p>
            )}
            {run.jobId !== null && rows.length === 0 && !all && (
                <p className="text-small text-muted-foreground">
                    {runningHere ? t('runTab.log.waitingForWorker') : t('runTab.log.noEntries')}
                </p>
            )}
            <ol className="flex flex-col gap-2">
                {shown.map((row) => (
                    <LogEntry
                        key={row.id}
                        row={row}
                        entering={isNew(String(row.id))}
                        marked={entry !== undefined && rowHasEntry(row, entry)}
                        running={runningHere}
                        agentName={step.node?.agentName ?? step.title}
                        stepTitle={step.title}
                        workerName={workerName}
                        outputs={step.node?.outputs}
                    />
                ))}
            </ol>
            {hidden > 0 && (
                <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="self-start pl-[4.75rem] text-small text-link hover:underline"
                >
                    {t('runTab.log.showMore', { count: hidden, step: step.title })}
                </button>
            )}
            {loop !== null && (
                <LoopBanner>
                    <strong className="font-medium">
                        {t('runTab.log.loopBack', {
                            target: loop.targetTitle,
                            count: loop.attempt,
                        })}
                        {loop.max !== null ? ` ${t('runTab.log.ofMax', { max: loop.max })}` : ''}
                    </strong>
                    {' · '}
                    {loop.resume ? t('runTab.log.loopResume') : t('runTab.log.loopFresh')}
                </LoopBanner>
            )}
            {run.error !== null && run.status !== 'passed' && (
                <Row time={run.finishedAt ? clockOf(run.finishedAt, i18n.language) : ''}>
                    <p className="rounded-ctl bg-err-bg px-2.5 py-1.5 text-small text-err-text">
                        {run.error}
                    </p>
                </Row>
            )}
            {run.wait?.mode === 'subTickets' && (
                <Row time={run.status === 'waiting' ? t('runTab.log.now') : ''}>
                    <SubTicketsWait ticket={ticket} run={run} />
                </Row>
            )}
            {openItem !== null && (
                <Row time={t('runTab.log.now')}>
                    <OpenQuestion workspaceId={workspaceId} itemId={openItem} />
                </Row>
            )}
            {runningHere && openItem === null && (
                <Row time={t('runTab.log.now')}>
                    <p className="flex items-center gap-2 py-1 text-small">
                        <Spinner className="size-3.5 text-link" />
                        <span className="text-link">{t('runTab.log.working')}</span>
                        {run.statusLine && (
                            <span className="min-w-0 truncate text-text-2">{run.statusLine}</span>
                        )}
                    </p>
                </Row>
            )}
        </div>
    );
}

/**
 * One row of the log. Memoised: the log draws again every second (its clock) and on every
 * new entry, and a row that did not change (its Markdown above all) is not drawn again.
 */
export const LogEntry = memo(function LogEntry({
    row,
    entering,
    marked,
    running,
    agentName,
    stepTitle,
    workerName,
    outputs,
}: {
    readonly row: LogRow;
    readonly entering: boolean;
    readonly marked: boolean;
    readonly running: boolean;
    readonly agentName: string;
    readonly stepTitle: string;
    readonly workerName: string | null;
    readonly outputs: readonly TicketNodeOutput[] | undefined;
}) {
    const { i18n } = useTranslation(TICKETS_NAMESPACE);
    const outputOf = (key: string | null) => outputs?.find((output) => output.key === key);
    return (
        <Row
            time={row.type === 'start' ? '' : clockOf(atOf(row), i18n.language)}
            entryId={row.id}
            marked={marked}
            entering={entering}
        >
            <LogRowView
                row={row}
                running={running}
                agentName={agentName}
                stepTitle={stepTitle}
                workerName={workerName}
                outputOf={outputOf}
            />
        </Row>
    );
});

function LoopBanner({ children }: { readonly children: ReactNode }) {
    return (
        <p className="flex items-start gap-2 rounded-box border border-warn-line bg-warn-bg px-3 py-2 text-small text-warn-text">
            <Repeat aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{children}</span>
        </p>
    );
}

/** The question or decision the step waits on, answered here (it is also in the Inbox). */
function OpenQuestion({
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
    const data = item.data;
    return (
        <div className="flex flex-col gap-2.5 rounded-box border border-warn-line bg-warn-bg/40 px-3.5 py-3">
            <p className="flex items-center justify-between gap-2 text-small">
                <span className="flex items-center gap-1.5 font-medium text-warn-text">
                    <Zap aria-hidden="true" className="size-3.5" />
                    {data.type === 'question'
                        ? data.source === 'agent'
                            ? t('question.agentAsks', { agent: data.agentName ?? data.nodeTitle })
                            : t('question.asks')
                        : t('runTab.log.needsDecision')}
                </span>
                <span className="text-muted-foreground">{t('runTab.log.waitsForYou')}</span>
            </p>
            {data.type === 'question' ? (
                <>
                    {data.question && <TranslatedMarkdown>{data.question}</TranslatedMarkdown>}
                    <AnswerQuestion workspaceId={workspaceId} item={data} />
                </>
            ) : (
                <ResolveStuck workspaceId={workspaceId} item={data} />
            )}
            <p className="text-small text-muted-foreground">{t('runTab.log.alsoInInbox')}</p>
        </div>
    );
}
