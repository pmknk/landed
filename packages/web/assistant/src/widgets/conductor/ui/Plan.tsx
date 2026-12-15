import type { ConductorPlan, ConductorSessionView, ConductorStep } from '@landed/contracts';
import { Button, Input, Spinner, enter, useArrivals, useChanged } from '@landed/design-system';
import {
    Check,
    CheckCircle2,
    ChevronsDownUp,
    ChevronsUpDown,
    GitPullRequest,
    Info,
    Map as MapIcon,
    Play,
    ScrollText,
    ShieldCheck,
    Workflow,
    X,
} from 'lucide-react';
import { Fragment, useId, useState, type JSX, type ReactNode } from 'react';
import { clock, duration, estimate, usd } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';
import { useConductorLogs } from '../model/logs';
import { runMs, stepViews, type StepView } from '../model/session';
import type { StepTab } from '../model/sheets';
import { Kbd } from './Kbd';
import { PlannerLog } from './PlannerLog';
import { SteerNote } from './Moments';
import { EnvChip, MomentLabel, PlaceChip, StepAvatar, TestChip, repoOf } from './parts';
import { MODE_LABEL } from './TopBar';

/** "Timeline | Map" in a plan's header. */
export function ViewSwitch({
    view,
    onView,
}: {
    readonly view: 'timeline' | 'map';
    readonly onView: (view: 'timeline' | 'map') => void;
}) {
    return (
        <div
            role="group"
            aria-label="Plan view"
            className="flex items-center gap-0.5 rounded-[8px] bg-muted-bg p-0.5"
        >
            {(['timeline', 'map'] as const).map((one) => (
                <button
                    key={one}
                    type="button"
                    aria-pressed={view === one}
                    onClick={() => onView(one)}
                    className={cx(
                        'inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2.5 text-body',
                        view === one
                            ? 'bg-background font-medium shadow-[0_0_0_1px_var(--line-2)]'
                            : 'text-text-2',
                    )}
                >
                    {one === 'map' ? (
                        <MapIcon aria-hidden="true" className="size-4" />
                    ) : (
                        <Workflow aria-hidden="true" className="size-4" />
                    )}
                    {one === 'map' ? 'Map' : 'Timeline'}
                </button>
            ))}
        </div>
    );
}

/** The summary, with draft agents' names in violet. */
function Summary({
    plan,
    drafts,
}: {
    readonly plan: ConductorPlan;
    readonly drafts: readonly string[];
}) {
    let parts: (string | JSX.Element)[] = [plan.summary];
    for (const name of drafts) {
        parts = parts.flatMap((part): (string | JSX.Element)[] =>
            typeof part !== 'string'
                ? [part]
                : part.split(name).flatMap((piece, index) =>
                      index === 0
                          ? [piece]
                          : [
                                <span
                                    key={`${name}-${index}`}
                                    className="font-medium text-tile-4-text"
                                >
                                    {name}
                                </span>,
                                piece,
                            ],
                  ),
        );
    }
    return <p className="text-[1.125rem] leading-8 text-text-2">{parts}</p>;
}

function PlanRow({
    step,
    index,
    selected,
    workerName,
    onSelect,
}: {
    readonly step: ConductorStep;
    readonly index: number;
    readonly selected: boolean;
    readonly workerName: string;
    readonly onSelect: () => void;
}) {
    return (
        <li>
            <button
                type="button"
                onClick={onSelect}
                aria-current={selected ? 'step' : undefined}
                className={cx(
                    'relative flex w-full items-start gap-4 rounded-[12px] px-3 py-3 text-start focus-visible:shadow-focus focus-visible:outline-none',
                    selected
                        ? 'bg-info-bg/60 shadow-[0_0_0_1px_var(--info-line)]'
                        : 'hover:bg-muted-bg/60',
                )}
            >
                <StepAvatar step={step} />
                <span className="w-4 pt-1.5 text-end text-body-lg text-faint tabular-nums">
                    {index + 1}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2 pt-0.5">
                        <span className="text-[1.125rem] font-semibold">{step.title}</span>
                        <span className="text-body-lg text-muted-foreground">{step.agentName}</span>
                        {step.kind === 'runTests' && step.tests?.environment ? (
                            <EnvChip name={step.tests.environment} />
                        ) : (
                            <PlaceChip place={step.place} worker={workerName} repo={repoOf(step)} />
                        )}
                        {step.original !== null ? (
                            <span className="text-small font-semibold text-link">edited</span>
                        ) : null}
                    </span>
                    <span className="text-body-lg text-text-2">{step.instruction}</span>
                </span>
                <span className="pt-1 text-body-lg text-muted-foreground tabular-nums">
                    {estimate(step.estimateMinutes)}
                </span>
            </button>
        </li>
    );
}

/** Plan vN as a vertical timeline, before it runs: Run plan and Ask for changes. */
export function PlanMoment({
    session,
    plan,
    selected,
    busy,
    view,
    onView,
    map,
    onSelect,
    onRun,
    onAskChanges,
    onUsePipeline,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan;
    readonly selected: string | null;
    readonly busy: boolean;
    readonly view: 'timeline' | 'map';
    readonly onView: (view: 'timeline' | 'map') => void;
    readonly map: ReactNode;
    readonly onSelect: (step: string) => void;
    readonly onRun: () => void;
    readonly onAskChanges: (note: string) => void;
    readonly onUsePipeline: () => void;
}) {
    const [asking, setAsking] = useState(false);
    const [note, setNote] = useState('');
    const total = plan.steps.reduce(
        (sum, step) => ({
            minutes: sum.minutes + (step.estimateMinutes ?? 0),
            usd: sum.usd + (step.estimateUsd ?? 0),
        }),
        { minutes: 0, usd: 0 },
    );
    const edited = plan.steps.some(({ original }) => original !== null);
    const waiting =
        session.state.status === 'waiting' &&
        (session.state.waitingOn === 'plan' || session.state.waitingOn === 'draftAgents');
    return (
        <section className="flex flex-col gap-5">
            <MomentLabel
                at={plan.createdAt}
                right={
                    <>
                        {edited ? (
                            <span className="rounded-[5px] bg-info-bg px-2 py-0.5 text-caption font-semibold tracking-[0.08em] text-info-text">
                                EDITED BY YOU
                            </span>
                        ) : null}
                        <ViewSwitch view={view} onView={onView} />
                    </>
                }
            >
                Plan v{plan.version} ·{' '}
                {waiting ? 'ready' : session.state.status === 'planning' ? 'changing' : 'ready'}
            </MomentLabel>
            <h3 className="text-[2rem] leading-10 font-semibold tracking-[-0.01em]">
                {plan.steps.length} steps · about {Math.round(total.minutes)} minutes · around{' '}
                {usd(total.usd)}
            </h3>
            <Summary plan={plan} drafts={session.state.drafts.map(({ name }) => name)} />
            <PlannerLog at={plan.createdAt} />
            {plan.existingPipeline !== null ? (
                <div className="flex flex-wrap items-center gap-3 rounded-[12px] border border-info-line bg-info-bg/50 px-4 py-3">
                    <Workflow aria-hidden="true" className="size-4 text-info-text" />
                    <span className="min-w-0 flex-1 text-body-lg">
                        The pipeline{' '}
                        <span className="font-semibold">{plan.existingPipeline.name}</span> fits
                        this ticket too.
                        {plan.existingPipeline.why ? (
                            <span className="text-muted-foreground">
                                {' '}
                                {plan.existingPipeline.why}
                            </span>
                        ) : null}
                    </span>
                    <Button variant="secondary" onClick={onUsePipeline} disabled={busy || !waiting}>
                        Use pipeline {plan.existingPipeline.name}
                    </Button>
                </div>
            ) : null}
            {view === 'map' ? (
                map
            ) : (
                <ol className="relative flex flex-col gap-0.5 before:absolute before:start-[1.875rem] before:top-6 before:bottom-6 before:w-px before:bg-line-2">
                    {plan.steps.map((step, index) => (
                        <PlanRow
                            key={step.id}
                            step={step}
                            index={index}
                            selected={selected === step.id}
                            workerName={session.workerName}
                            onSelect={() => onSelect(step.id)}
                        />
                    ))}
                </ol>
            )}
            {waiting ? (
                <div className="flex flex-wrap items-center gap-3">
                    <Button size="lg" onClick={onRun} disabled={busy}>
                        <Play aria-hidden="true" />
                        Run plan
                    </Button>
                    <Button
                        size="lg"
                        variant="secondary"
                        onClick={() => setAsking((on) => !on)}
                        disabled={busy}
                    >
                        Ask for changes
                    </Button>
                    <span className="ms-auto flex items-center gap-1.5 text-body text-muted-foreground">
                        <ShieldCheck aria-hidden="true" className="size-4 text-primary" />
                        {MODE_LABEL[session.state.mode]} · stops before merge ·<Kbd>⌘</Kbd>
                        <Kbd>↵</Kbd>
                    </span>
                </div>
            ) : null}
            {asking ? (
                <form
                    className="flex gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (note.trim() === '') return;
                        onAskChanges(note.trim());
                        setAsking(false);
                        setNote('');
                    }}
                >
                    <Input
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        placeholder="What should change?"
                        aria-label="What should change?"
                    />
                    <Button type="submit" disabled={busy}>
                        Send
                    </Button>
                </form>
            ) : null}
        </section>
    );
}

const STATE_MARK: Record<StepView['state'], ReactNode> = {
    done: <Check className="size-3.5 text-ok" />,
    running: <Spinner className="size-3.5 text-primary" />,
    failed: <X className="size-3.5 text-err" />,
    waiting: <span className="size-2 rounded-full bg-warn" />,
    pending: null,
    stopped: <span className="size-2 rounded-full bg-faint" />,
};

function Mark({ state }: { readonly state: StepView['state'] }) {
    // Keyed by the state, so a step that finishes swaps its spinner for a check that fades in.
    const changed = useChanged(state);
    return (
        <span
            aria-hidden="true"
            className={cx(
                'relative z-[1] inline-flex size-6 shrink-0 items-center justify-center rounded-full transition-colors duration-300',
                state === 'done' && 'bg-ok-bg',
                state === 'failed' && 'bg-err-bg',
                state === 'pending' && 'border border-line-3 bg-background',
                (state === 'running' || state === 'waiting' || state === 'stopped') &&
                    'border border-line-2 bg-background',
            )}
        >
            <span key={state} className="inline-flex" {...enter(changed, 'mark')}>
                {STATE_MARK[state]}
            </span>
        </span>
    );
}

/** The tests a Run tests step names, as chips with what its run says. */
function testChips(view: StepView, indent = true): ReactNode {
    const ids = view.step.tests?.testIds ?? [];
    if (ids.length === 0) return null;
    const failures = view.run?.failures ?? '';
    const state = (id: string): 'passed' | 'failed' | 'running' | 'pending' =>
        view.state === 'running'
            ? 'running'
            : view.state === 'pending'
              ? 'pending'
              : failures.includes(id) ||
                  (view.state === 'failed' && failures.includes('no results'))
                ? 'failed'
                : view.state === 'failed'
                  ? 'failed'
                  : 'passed';
    return (
        <div className={cx('flex flex-wrap items-center gap-1.5', indent && 'ps-[4.25rem]')}>
            {view.step.kind === 'writeTests' ? (
                <span className="me-1 text-body text-muted-foreground">Red first</span>
            ) : null}
            {ids.map((id) => (
                <TestChip
                    key={id}
                    id={id}
                    state={view.step.kind === 'writeTests' ? 'failed' : state(id)}
                />
            ))}
        </div>
    );
}

function DoneRow({
    view,
    faded,
    entering = false,
    onLog,
}: {
    readonly view: StepView;
    readonly faded?: boolean;
    readonly entering?: boolean;
    /** Opens the step's log in the inspector. */
    readonly onLog?: () => void;
}) {
    const run = view.run;
    const failedTests = view.step.kind === 'runTests' && view.state === 'failed';
    return (
        <li
            {...enter(entering)}
            className={cx('flex flex-col gap-2 py-1.5', faded && 'opacity-45')}
        >
            <div className="flex items-center gap-3">
                <Mark state={view.state} />
                <span className="w-4 text-end text-body-lg text-faint tabular-nums">
                    {view.index + 1}
                </span>
                <span className="text-body-lg font-semibold">{view.step.title}</span>
                <span
                    className={cx(
                        'min-w-0 flex-1 truncate text-body-lg',
                        failedTests ? 'text-err-text' : 'text-muted-foreground',
                    )}
                >
                    {failedTests ? 'failed' : (run?.summary ?? run?.notes ?? view.step.agentName)}
                </span>
                {run !== null ? (
                    <span className="text-body text-faint tabular-nums">
                        {duration(runMs(run))}
                        {run.costUsd !== null ? ` · ${usd(run.costUsd)}` : ''}
                    </span>
                ) : null}
                {run !== null && onLog !== undefined ? (
                    <button
                        type="button"
                        onClick={onLog}
                        aria-label={`Log of step ${view.index + 1}: ${view.step.title}`}
                        title="Open the step's log"
                        className="inline-flex h-7 items-center gap-1 rounded-ctl px-1.5 text-small text-muted-foreground hover:bg-muted-bg hover:text-foreground"
                    >
                        <ScrollText aria-hidden="true" className="size-3.5" />
                        Log
                    </button>
                ) : null}
            </div>
            {view.step.kind === 'writeTests' || view.step.kind === 'runTests'
                ? testChips(view)
                : null}
            {failedTests && run?.failures ? (
                <p className="ms-[4.25rem] border-s-2 border-err ps-3 text-body whitespace-pre-wrap text-text-2">
                    {run.failures.slice(0, 400)}
                </p>
            ) : null}
            {view.state === 'failed' && view.step.kind !== 'runTests' && run?.error ? (
                <p className="ms-[4.25rem] border-s-2 border-err ps-3 text-body text-text-2">
                    {run.error}
                </p>
            ) : null}
        </li>
    );
}

function PendingRow({
    view,
    workerName,
    entering = false,
}: {
    readonly view: StepView;
    readonly workerName: string;
    readonly entering?: boolean;
}) {
    return (
        <li {...enter(entering)} className="flex items-center gap-3 py-1.5 opacity-60">
            <Mark state="pending" />
            <span className="w-4 text-end text-body-lg text-faint tabular-nums">
                {view.index + 1}
            </span>
            <span className="text-body-lg font-medium">{view.step.title}</span>
            <span className="text-body-lg text-muted-foreground">{view.step.agentName}</span>
            {view.step.kind === 'runTests' && view.step.tests?.environment ? (
                <EnvChip name={view.step.tests.environment} />
            ) : (
                <PlaceChip place={view.step.place} worker={workerName} repo={repoOf(view.step)} />
            )}
            <span className="ms-auto text-body text-faint">
                {estimate(view.step.estimateMinutes)}
            </span>
        </li>
    );
}

function CurrentCard({
    view,
    session,
    statusLine,
    onOpen,
    entering = false,
}: {
    readonly view: StepView;
    readonly session: ConductorSessionView;
    readonly statusLine: string | null;
    readonly onOpen: (tab: StepTab) => void;
    readonly entering?: boolean;
}) {
    const run = view.run;
    const logs = useConductorLogs();
    const [expanded, setExpanded] = useState(false);
    const logId = useId();
    return (
        <li
            {...enter(entering)}
            data-focus="true"
            className="relative -mx-4 my-1.5 flex gap-4 rounded-[14px] border border-line bg-background px-4 py-4 shadow-[0_8px_24px_-16px_rgba(0,0,0,0.25)]"
        >
            <StepAvatar step={view.step} pulse />
            <span className="w-4 pt-1.5 text-end text-body-lg text-faint tabular-nums">
                {view.index + 1}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[1.125rem] font-semibold">{view.step.title}</span>
                    <span className="text-body-lg text-muted-foreground">
                        {view.step.agentName}
                    </span>
                    <PlaceChip
                        place={view.step.place}
                        worker={session.workerName}
                        repo={repoOf(view.step)}
                    />
                    {view.step.rules.map((rule) => (
                        <span
                            key={rule}
                            className="rounded-[5px] bg-err-bg px-1.5 text-small font-medium text-err-text"
                        >
                            {rule}
                        </span>
                    ))}
                    <span className="ms-auto text-body font-medium text-link tabular-nums">
                        {duration(runMs(run))}
                        {run?.costUsd != null ? ` · ${usd(run.costUsd)}` : ''}
                    </span>
                </div>
                <p className="text-body-lg text-text-2">{view.step.instruction}</p>
                <p className="flex items-center gap-2 text-body-lg">
                    {view.state === 'waiting' ? (
                        <span className="text-warn-text">Waiting for an answer in the Inbox</span>
                    ) : (
                        <>
                            <Spinner className="size-4 text-primary" />
                            {statusLine ?? 'Working'}
                        </>
                    )}
                    <span className="ms-auto text-small text-faint">
                        {run ? clock(run.startedAt) : ''}
                    </span>
                </p>
                {view.step.kind === 'runTests' || view.step.kind === 'writeTests'
                    ? testChips(view, false)
                    : null}
                {run !== null && logs.slots !== null ? (
                    <div id={logId} className="flex min-w-0 flex-col">
                        {logs.slots.tail(run.runId, expanded)}
                    </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-4 text-body text-text-2">
                    {run !== null && logs.slots !== null ? (
                        <button
                            type="button"
                            aria-expanded={expanded}
                            aria-controls={logId}
                            onClick={() => setExpanded((now) => !now)}
                            className="inline-flex items-center gap-1 hover:text-link"
                        >
                            {expanded ? (
                                <ChevronsDownUp aria-hidden="true" className="size-3.5" />
                            ) : (
                                <ChevronsUpDown aria-hidden="true" className="size-3.5" />
                            )}
                            {expanded ? 'Collapse log' : 'Expand log'}
                        </button>
                    ) : null}
                    <button
                        type="button"
                        onClick={() => onOpen('details')}
                        className="hover:text-link"
                    >
                        Inspect step
                    </button>
                    {run !== null && logs.slots !== null ? (
                        <button
                            type="button"
                            onClick={() => onOpen('log')}
                            className="hover:text-link"
                        >
                            Full log <Kbd>⌘2</Kbd>
                        </button>
                    ) : null}
                    <a
                        className="ms-auto text-small text-muted-foreground hover:text-link"
                        href={`/projects/${session.projectId}/tickets/${session.ticket.number}?tab=run${run ? `&step=${run.runId}` : ''}`}
                    >
                        Open in ticket ↗
                    </a>
                </div>
            </div>
        </li>
    );
}

/** The running (or finished) plan: done steps on one line, the current one expanded. */
export function RunMoment({
    session,
    plan,
    view,
    onView,
    map,
    onOpenStep,
    collapsedDone,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan;
    readonly view: 'timeline' | 'map';
    readonly onView: (view: 'timeline' | 'map') => void;
    readonly map: ReactNode;
    readonly onOpenStep: (step: string, tab?: StepTab) => void;
    /** Done steps before the first that is not done fold into one line (a replan waits). */
    readonly collapsedDone: boolean;
}) {
    const views = stepViews(session, plan);
    const logs = useConductorLogs();
    const current = views.findIndex(({ state }) => state === 'running' || state === 'waiting');
    const done = views.filter(({ state }) => state === 'done').length;
    const spent = session.costUsd;
    const minutes =
        session.state.runStartedAt === null
            ? 0
            : Math.round((Date.now() - Date.parse(session.state.runStartedAt)) / 60_000);
    const left = views
        .filter(({ state }) => state === 'pending' || state === 'running')
        .reduce((sum, one) => sum + (one.step.estimateMinutes ?? 0), 0);
    const steers = session.state.steers;
    const steerAfter = (index: number): typeof steers => {
        const view = views[index];
        const next = views[index + 1];
        if (view === undefined) return [];
        const end = view.run?.finishedAt ?? null;
        const nextEnd = next?.run?.finishedAt ?? null;
        return steers.filter((steer) => {
            if (end === null) return false;
            const at = Date.parse(steer.at);
            return (
                at >= Date.parse(end) &&
                (nextEnd === null || at < Date.parse(nextEnd)) &&
                (next?.state !== 'pending' || current === -1 || index + 1 === current)
            );
        });
    };
    const firstOpen = views.findIndex(({ state }) => state !== 'done');
    const fold = collapsedDone && firstOpen > 1;
    const over = session.state.status === 'done' || session.state.status === 'stopped';
    const rowOf = (one: StepView) =>
        one.state === 'running' || one.state === 'waiting'
            ? 'current'
            : one.state === 'pending'
              ? 'pending'
              : 'done';
    // A step whose row changes (pending → working → done) and a steer that comes in while the
    // flow is open fade in; the rows the flow opened with do not.
    const isNew = useArrivals(
        [
            ...views.map((one) => `${one.step.id}:${rowOf(one)}`),
            ...steers.map(({ id }) => `steer:${id}`),
        ],
        { scope: session.id },
    );
    return (
        <section data-moment="run" className="flex flex-col gap-4">
            <MomentLabel at={plan.approvedAt} right={<ViewSwitch view={view} onView={onView} />}>
                Plan v{plan.version} · {over ? 'ran' : 'approved'}
                {plan.approvedAt ? ` ${clock(plan.approvedAt)}` : ''}
            </MomentLabel>
            {over ? null : (
                <h3 className="flex flex-wrap items-baseline gap-x-3 text-[1.75rem] leading-9 font-semibold">
                    {current >= 0
                        ? `Running · step ${current + 1} of ${views.length}`
                        : session.state.status === 'replanning'
                          ? 'Replanning'
                          : `${done} of ${views.length} steps done`}
                    <span className="text-body-lg font-normal text-muted-foreground">
                        {minutes} min · {usd(spent)} so far
                        {left > 0 ? ` · est. ${Math.round(left)} min left` : ''}
                    </span>
                </h3>
            )}
            {view === 'map' ? (
                map
            ) : (
                <ol className="relative flex flex-col before:absolute before:start-3 before:top-3 before:bottom-3 before:w-px before:bg-line-2">
                    {fold ? (
                        <li className="flex items-center gap-3 py-1.5">
                            <Mark state="done" />
                            <span className="text-body-lg font-semibold">
                                Steps 1–{firstOpen} done
                            </span>
                            <span className="text-body-lg text-muted-foreground">
                                · {steers.length} steer{steers.length === 1 ? '' : 's'}
                            </span>
                        </li>
                    ) : null}
                    {views.map((one, index) => (
                        <Fragment key={one.step.id}>
                            {fold && index < firstOpen ? null : one.state === 'running' ||
                              one.state === 'waiting' ? (
                                <CurrentCard
                                    view={one}
                                    session={session}
                                    statusLine={null}
                                    onOpen={(tab) => onOpenStep(one.step.id, tab)}
                                    entering={isNew(`${one.step.id}:current`)}
                                />
                            ) : one.state === 'pending' ? (
                                <PendingRow
                                    view={one}
                                    workerName={session.workerName}
                                    entering={isNew(`${one.step.id}:pending`)}
                                />
                            ) : (
                                <DoneRow
                                    view={one}
                                    entering={isNew(`${one.step.id}:done`)}
                                    onLog={
                                        logs.slots === null
                                            ? undefined
                                            : () => onOpenStep(one.step.id, 'log')
                                    }
                                />
                            )}
                            {fold && index < firstOpen - 1
                                ? null
                                : steerAfter(index).map((steer) => (
                                      <li
                                          key={steer.id}
                                          className="my-2 ms-12"
                                          {...enter(isNew(`steer:${steer.id}`))}
                                      >
                                          <SteerNote steer={steer} by={session.createdByName} />
                                      </li>
                                  ))}
                        </Fragment>
                    ))}
                </ol>
            )}
        </section>
    );
}

/** Done: one sentence, five numbers, the pull requests, the tests, Save as pipeline. */
export function DoneMoment({
    session,
    plan,
    busy,
    onSavePipeline,
    onSaveDraft,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan;
    readonly busy: boolean;
    readonly onSavePipeline: (name: string) => void;
    readonly onSaveDraft: (name: string) => void;
}) {
    const { state } = session;
    const suggestion = state.pipelineSuggestion;
    const [name, setName] = useState(suggestion?.name ?? session.title.slice(0, 40));
    const [later, setLater] = useState(false);
    const minutes =
        state.runStartedAt === null || state.finishedAt === null
            ? 0
            : Math.max(
                  1,
                  Math.round(
                      (Date.parse(state.finishedAt) - Date.parse(state.runStartedAt)) / 60_000,
                  ),
              );
    const replans = state.replans.filter(
        ({ status }) => status === 'approved' || status === 'autoApplied',
    ).length;
    const criteria = state.understanding?.criteria.length ?? 0;
    const runTests = session.runs
        .filter(
            (run) =>
                plan.steps.some((step) => step.id === run.step && step.kind === 'runTests') &&
                !run.superseded,
        )
        .at(-1);
    const testIds = plan.steps
        .filter(({ kind }) => kind === 'runTests')
        .flatMap((step) =>
            (step.tests?.testIds ?? []).map((id) => ({ id, env: step.tests?.environment ?? null })),
        );
    const unsaved = state.drafts.filter(({ savedAgentId }) => savedAgentId === null);
    const numbers: readonly [string, string][] = [
        [`${minutes} min`, `${plan.steps.length} steps`],
        [usd(session.costUsd), `of ${usd(state.limits.budgetUsd)}`],
        [`${replans} of ${state.limits.maxReplans}`, 'replans'],
        [String(state.steers.length), 'steers'],
        [criteria > 0 ? `${criteria} / ${criteria}` : '—', 'criteria met'],
    ];
    return (
        <section className="flex flex-col gap-5">
            <MomentLabel at={state.finishedAt}>Done</MomentLabel>
            <h3 className="flex items-center gap-4 text-[2rem] leading-10 font-semibold tracking-[-0.01em]">
                <span
                    aria-hidden="true"
                    className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-ok-bg text-ok"
                >
                    <Check className="size-6" strokeWidth={2.5} />
                </span>
                Done. {session.ticket.title.replace(/\.$/, '')}.
            </h3>
            {state.doneSummary ? (
                <p className="text-[1.125rem] leading-8 text-text-2">{state.doneSummary}</p>
            ) : null}
            <dl className="flex flex-wrap gap-x-10 gap-y-3">
                {numbers.map(([value, label]) => (
                    <div key={label} className="flex flex-col">
                        <dt className="order-2 text-body text-muted-foreground">{label}</dt>
                        <dd className="order-1 text-[1.5rem] leading-8 font-semibold tabular-nums">
                            {value}
                        </dd>
                    </div>
                ))}
            </dl>
            {session.ticket.pullRequests.length > 0 ? (
                <ul className="grid gap-3 sm:grid-cols-2">
                    {session.ticket.pullRequests.map((pr) => (
                        <li
                            key={`${pr.repo}-${pr.branch}`}
                            className="flex flex-col gap-2 rounded-[12px] border border-line bg-background px-4 py-3"
                        >
                            <div className="flex items-center gap-2">
                                <GitPullRequest aria-hidden="true" className="size-4 text-ok" />
                                <span className="font-mono text-mono text-text-2">{pr.repo}</span>
                                <span className="font-semibold">
                                    {pr.number === null ? 'pushed' : `#${pr.number}`}
                                </span>
                                <span className="ms-auto rounded-full bg-ok-bg px-2 text-small font-medium text-ok-text">
                                    Open
                                </span>
                            </div>
                            <span className="truncate text-body-lg">{pr.branch}</span>
                            {pr.url ? (
                                <a
                                    href={pr.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="self-end text-body text-link"
                                >
                                    Open ↗
                                </a>
                            ) : null}
                        </li>
                    ))}
                </ul>
            ) : null}
            {testIds.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body text-muted-foreground">Tests</span>
                    {testIds.map(({ id, env }) => (
                        <TestChip
                            key={`${id}-${env}`}
                            id={env ? `${id} · ${env}` : id}
                            state={runTests?.output === 'passed' ? 'passed' : 'failed'}
                        />
                    ))}
                </div>
            ) : null}
            {unsaved.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-body">
                    <Info aria-hidden="true" className="size-4 text-muted-foreground" />
                    Draft agents of this ticket:
                    {unsaved.map((draft) => (
                        <Button
                            key={draft.name}
                            size="sm"
                            variant="secondary"
                            onClick={() => onSaveDraft(draft.name)}
                            disabled={busy}
                        >
                            Save {draft.name} to library
                        </Button>
                    ))}
                </div>
            ) : null}
            {state.savedPipeline !== null ? (
                <p className="flex items-center gap-2 rounded-[12px] bg-ok-bg px-4 py-3 text-body-lg text-ok-text">
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                    Saved as pipeline “{state.savedPipeline.name}”
                    {state.savedPipeline.skipped.length > 0
                        ? ` · left out: ${state.savedPipeline.skipped.join(', ')}`
                        : ''}
                </p>
            ) : suggestion !== null && !later ? (
                <form
                    className="flex flex-col gap-3 rounded-[14px] bg-muted-bg px-5 py-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (name.trim() !== '') onSavePipeline(name.trim());
                    }}
                >
                    <p className="flex flex-wrap items-baseline gap-2">
                        <Workflow
                            aria-hidden="true"
                            className="size-4 self-center text-tile-4-text"
                        />
                        <span className="text-[1.125rem] font-semibold">Save as pipeline</span>
                        <span className="text-body-lg text-muted-foreground">
                            {suggestion.timesRun >= 3
                                ? `You’ve run this plan ${suggestion.timesRun} times — save it as a pipeline?`
                                : `Next time, start from these ${plan.steps.length} steps.`}
                            {suggestion.types.length > 0
                                ? ` Fits ${suggestion.types.join(', ')} tickets.`
                                : ''}
                        </span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Input
                            className="min-w-[16rem] flex-1"
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            aria-label="Pipeline name"
                            maxLength={40}
                        />
                        <Button type="submit" disabled={busy}>
                            Save pipeline
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setLater(true)}>
                            Not now
                        </Button>
                    </div>
                    <p className="flex items-center gap-1.5 text-body text-muted-foreground">
                        <Info aria-hidden="true" className="size-4" />
                        Keeps agents, places and your rules.
                        {unsaved.length > 0
                            ? ` Steps of the draft ${unsaved.map(({ name: one }) => one).join(', ')} are left out unless it is saved to the library first.`
                            : state.drafts.length > 0
                              ? ` The draft ${state.drafts.map(({ name: one }) => one).join(', ')} is in the library and comes with it.`
                              : ''}
                    </p>
                </form>
            ) : null}
        </section>
    );
}
