import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { planToGraph, type ConductorSessionView, type Role } from '@landed/contracts';
import { Button, Spinner, enter, useArrivals } from '@landed/design-system';
import { PipelineMiniMap } from '@landed/web-pipeline';
import { useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Compass, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DOT_CLASS, useConductorActions } from '../../../entities/conductor';
import { chatQueries } from '../../../entities/chat';
import { ChangeSet } from '../../../features/apply-suggestion';
import { cx } from '../../../shared/lib/cx';
import { currentPlanOf, PHASES, phaseOf, stepViews } from '../model/session';
import {
    ConductorLogsContext,
    plannerTurnAt,
    type ConductorLogSlots,
    type ConductorLogs,
} from '../model/logs';
import type { SheetName, StepTab } from '../model/sheets';
import { ConductorChrome } from './ConductorChrome';
import { Composer } from './Composer';
import {
    AnsweredQuestion,
    GoalMoment,
    LimitCard,
    OpenQuestion,
    ReplanCard,
    SteerNote,
    UnderstoodMoment,
} from './Moments';
import { Palette, type PaletteCommand } from './Palette';
import { PlannerLog } from './PlannerLog';
import { DoneMoment, PlanMoment, RunMoment } from './Plan';
import { ContextSheet, PlanSheet, TestsSheet } from './Sheets';
import { TopBar } from './TopBar';

export interface SessionViewProps {
    readonly workspaceId: string;
    readonly session: ConductorSessionView;
    readonly role: Role | undefined;
    /** The ticket's map as it runs (the pipeline map, read only). */
    readonly renderRunMap: () => ReactNode;
    /** The ticket's test drafts and results (Accept / Reject). */
    readonly renderTicketTests: () => ReactNode;
    /** The steps' live logs (the ticket's run log), from the route. */
    readonly logs?: ConductorLogSlots;
}

/** Whether the window is at least this wide. */
function useWide(px: number): boolean {
    const query = `(min-width: ${px}px)`;
    const [wide, setWide] = useState(
        () => typeof window !== 'undefined' && window.matchMedia(query).matches,
    );
    useEffect(() => {
        const list = window.matchMedia(query);
        const on = () => setWide(list.matches);
        list.addEventListener('change', on);
        return () => list.removeEventListener('change', on);
    }, [query]);
    return wide;
}

/**
 * A Conductor session, full screen: the top bar, the flow of moments (goal, understanding,
 * questions, plan, run, replans, steers, change sets, limits, done) in one centred column, the
 * composer at the bottom, a rail on the left, and the Context (⌘1), Plan (⌘2) and Tests (⌘3)
 * sheets. Wide windows put the sheets beside the flow; narrow ones lay them over it.
 */
export function SessionView({
    workspaceId,
    session,
    role,
    renderRunMap,
    renderTicketTests,
    logs,
}: SessionViewProps) {
    useDocumentTitle(`Conductor — ${session.ticket.key}`);
    const api = useApiClient();
    const navigate = useNavigate();
    const actions = useConductorActions(workspaceId, session.id);
    const busy = Object.values(actions).some((one) => one.isPending);
    const wide = useWide(1280);
    const medium = useWide(900);
    const [open, setOpen] = useState<ReadonlySet<SheetName>>(new Set());
    const [stepId, setStepId] = useState<string | null>(null);
    const [stepTab, setStepTab] = useState<StepTab>('details');
    const [view, setView] = useState<'timeline' | 'map'>('timeline');
    const [palette, setPalette] = useState(false);
    const plan = currentPlanOf(session);
    const { state } = session;
    const proposed = state.replans.find(({ status }) => status === 'proposed') ?? null;
    const running = state.runStartedAt !== null;
    const toggle = useCallback((sheet: SheetName) => {
        setOpen((now) => {
            const next = new Set(now);
            if (next.has(sheet)) next.delete(sheet);
            else {
                if (sheet === 'plan') next.delete('tests');
                if (sheet === 'tests') next.delete('plan');
                next.add(sheet);
            }
            return next;
        });
    }, []);
    const openStep = useCallback((id: string, tab: StepTab = 'details') => {
        setStepId(id);
        setStepTab(tab);
        setOpen((now) => new Set([...[...now].filter((one) => one !== 'tests'), 'plan' as const]));
    }, []);
    const conversation = useQuery({
        ...chatQueries.detail(api, workspaceId, session.conversationId),
        // Its messages are the Planner's turns: their change sets, and the Planner's log.
        enabled: session.mine,
        refetchInterval: session.plannerBusy ? 2_000 : false,
    });
    const messages = conversation.data?.messages;
    const logContext = useMemo<ConductorLogs>(
        () => ({
            slots: logs ?? null,
            plannerTurnAt: (at) => (messages ? plannerTurnAt(messages, at) : null),
            plannerTurn: (id) => messages?.find((message) => message.id === id) ?? null,
        }),
        [logs, messages],
    );

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const mod = event.metaKey || event.ctrlKey;
            if (mod && event.key === '1') {
                event.preventDefault();
                toggle('context');
            } else if (mod && event.key === '2') {
                event.preventDefault();
                toggle('plan');
            } else if (mod && event.key === '3') {
                event.preventDefault();
                toggle('tests');
            } else if (mod && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setPalette(true);
            } else if (mod && event.key === 'Enter' && state.waitingOn === 'plan') {
                event.preventDefault();
                actions.act.mutate({ action: 'runPlan' });
            } else if (event.key === 'Escape' && !palette) {
                if (open.size > 0) setOpen(new Set());
                else
                    void navigate({
                        to: '/projects/$projectId/tickets/$ticketNumber',
                        params: {
                            projectId: session.projectId,
                            ticketNumber: String(session.ticket.number),
                        },
                    });
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [
        actions.act,
        navigate,
        open.size,
        palette,
        session.projectId,
        session.ticket.number,
        state.waitingOn,
        toggle,
    ]);

    // The moment that asks for attention scrolls into view when it changes: the open
    // question, the plan to approve, the step that runs, the proposed replan.
    const focusKey = [
        state.status,
        state.waitingOn,
        session.ticket.currentNodeId,
        state.questions.length,
        state.replans.length,
    ].join(':');
    useEffect(() => {
        const target = document.querySelector('[data-focus="true"]');
        const scroller = document.querySelector('[data-flow-scroll]');
        if (!(target instanceof HTMLElement) || !(scroller instanceof HTMLElement)) return;
        const box = scroller.getBoundingClientRect();
        const offset = target.getBoundingClientRect().top - box.top;
        let top = scroller.scrollTop + offset - 24;
        if (state.status === 'running') {
            // The running step sits mid-view, but never so low that its section's header
            // ("Plan v1 · approved", Timeline | Map) leaves the top while the step still fits.
            const centred =
                scroller.scrollTop + offset - (box.height / 2 - target.clientHeight / 2);
            const section = target.closest('[data-moment]');
            const header =
                section instanceof HTMLElement
                    ? scroller.scrollTop + section.getBoundingClientRect().top - box.top - 24
                    : centred;
            const fits =
                offset + target.clientHeight - (header - scroller.scrollTop) < box.height - 48;
            top = fits ? Math.min(centred, header) : centred;
        }
        scroller.scrollTo({ top: Math.max(0, top) });
    }, [focusKey, state.status]);

    const overlay = !wide;
    const commands: PaletteCommand[] = useMemo(
        () => [
            ...(state.status === 'running'
                ? [
                      {
                          id: 'pause',
                          label: 'Pause the run',
                          run: () => actions.act.mutate({ action: 'pause' }),
                      },
                  ]
                : []),
            ...(state.status === 'paused'
                ? [
                      {
                          id: 'resume',
                          label: 'Resume',
                          run: () => actions.act.mutate({ action: 'resume' }),
                      },
                  ]
                : []),
            ...(plan !== null && !running
                ? [
                      {
                          id: 'replan',
                          label: 'Re-plan with a note…',
                          run: () =>
                              actions.act.mutate({
                                  action: 'askChanges',
                                  note: 'Re-plan, please.',
                              }),
                      },
                  ]
                : []),
            { id: 'context', label: 'Context', hint: '⌘1', run: () => toggle('context') },
            { id: 'plan', label: 'Plan sheet', hint: '⌘2', run: () => toggle('plan') },
            { id: 'tests', label: 'Tests', hint: '⌘3', run: () => toggle('tests') },
            {
                id: 'map',
                label: view === 'map' ? 'Show the timeline' : 'Show the map',
                run: () => setView(view === 'map' ? 'timeline' : 'map'),
            },
            ...(plan?.steps ?? []).map((step, index) => ({
                id: `step-${step.id}`,
                label: `Open step ${index + 1} · ${step.title}`,
                run: () => openStep(step.id),
            })),
            {
                id: 'ticket',
                label: `Jump to ticket ${session.ticket.key}`,
                run: () =>
                    void navigate({
                        to: '/projects/$projectId/tickets/$ticketNumber',
                        params: {
                            projectId: session.projectId,
                            ticketNumber: String(session.ticket.number),
                        },
                    }),
            },
        ],
        [
            actions.act,
            navigate,
            openStep,
            plan,
            running,
            session.projectId,
            session.ticket.key,
            session.ticket.number,
            state.status,
            toggle,
            view,
        ],
    );

    const planMap =
        plan === null ? null : running ? (
            renderRunMap()
        ) : (
            <PipelineMiniMap
                graph={planToGraph(plan, state.drafts)}
                label={`Map of plan v${plan.version}`}
                current={stepId}
                className="h-[32rem] rounded-[12px] border border-line bg-background"
            />
        );
    const questions = state.questions;
    const openQuestion = questions.find(({ answer }) => answer === null) ?? null;
    const done = state.status === 'done';
    const composer = done
        ? {
              placeholder: 'Ask about this run or start a follow-up…',
              hint: 'Follow-ups go to the Planner',
              chips: [
                  { label: 'Ask a follow-up', text: 'What should happen next for this ticket?' },
              ],
          }
        : openQuestion !== null
          ? {
                placeholder: 'Add context or answer in your own words…',
                hint: 'Answers and notes go to the Planner',
                chips: [
                    {
                        label: 'Decide the rest yourself',
                        text: 'Decide the remaining questions yourself and plan.',
                    },
                ],
            }
          : proposed !== null
            ? {
                  placeholder: 'Steer the plan…',
                  hint: 'Steers go to the Planner · it replies in the flow',
                  chips: [
                      {
                          label: 'Why not loop the code step?',
                          text: 'Why not loop the code step instead?',
                      },
                  ],
              }
            : running
              ? {
                    placeholder: 'Steer the plan…',
                    hint: 'Steers go to the Planner · it replies in the flow',
                    chips: [
                        { label: 'Pause after this step', text: 'Pause after this step.' },
                        {
                            label: 'Explain this step',
                            text: 'Explain what the current step does and why.',
                        },
                    ],
                }
              : state.status === 'planning'
                ? {
                      placeholder: 'Add context while I read…',
                      hint: 'Notes go to the Planner',
                      chips: [],
                  }
                : { placeholder: 'Steer the plan…', hint: 'Steers go to the Planner', chips: [] };

    const steersBeforeRun = running ? [] : state.steers;
    const changeSetMessages = (conversation.data?.messages ?? []).filter(
        (message) => message.suggestions.length > 0,
    );
    // The moments that arrive while the flow is open (a question, the plan, a steer, a replan,
    // the Planner at work) fade in; the ones the session opened with do not.
    const plannerKey = session.plannerBusy
        ? 'planner'
        : state.waitingOn === 'planner'
          ? 'planner-stopped'
          : null;
    const limited = state.status === 'waiting' && state.waitingOn === 'limit';
    const isNew = useArrivals(
        [
            plan === null ? 'goal' : '',
            ...(plan === null
                ? questions.map(({ id, answer }) => `q:${id}:${answer === null ? 'open' : 'done'}`)
                : []),
            ...steersBeforeRun.map(({ id }) => `steer:${id}`),
            done && plan !== null ? 'done' : '',
            plan !== null && !running ? `plan:${plan.version}` : '',
            plan !== null && running ? 'run' : '',
            ...state.replans.map(({ id, status }) => `replan:${id}:${status}`),
            limited ? 'limit' : '',
            plannerKey ?? '',
        ].filter((key) => key !== ''),
        { scope: session.id },
    );

    return (
        <ConductorLogsContext.Provider value={logContext}>
            <ConductorChrome
                bar={
                    <TopBar
                        session={session}
                        open={open}
                        onToggle={toggle}
                        compact={!medium}
                        onMode={(mode) => actions.act.mutate({ action: 'setMode', mode })}
                        onPause={() => actions.act.mutate({ action: 'pause' })}
                        onResume={() => actions.act.mutate({ action: 'resume' })}
                        onStop={() => actions.act.mutate({ action: 'stop' })}
                    />
                }
                close={
                    <Button variant="ghost" size="icon" aria-label="Back to the ticket" asChild>
                        <Link
                            to="/projects/$projectId/tickets/$ticketNumber"
                            params={{
                                projectId: session.projectId,
                                ticketNumber: String(session.ticket.number),
                            }}
                        >
                            <X aria-hidden="true" />
                        </Link>
                    </Button>
                }
            >
                {open.has('context') ? (
                    <ContextSheet
                        session={session}
                        plan={plan}
                        overlay={overlay}
                        onClose={() => toggle('context')}
                    />
                ) : null}
                {overlay && open.size > 0 ? (
                    <button
                        type="button"
                        aria-label="Close the sheets"
                        className="absolute inset-0 z-10 bg-overlay/40"
                        onClick={() => setOpen(new Set())}
                    />
                ) : null}
                <Rail session={session} onStep={openStep} />
                <main className="flex min-w-0 flex-1 flex-col">
                    <div data-flow-scroll className="min-h-0 flex-1 overflow-y-auto">
                        <div
                            className={cx(
                                'mx-auto flex w-full flex-col gap-8 px-6 pt-8 pb-16 [&>*]:scroll-mt-6',
                                view === 'map' && running ? 'max-w-[64rem]' : 'max-w-[50rem]',
                            )}
                        >
                            {plan === null ? <GoalMoment session={session} /> : null}
                            <UnderstoodMoment
                                session={session}
                                collapsed={plan !== null}
                                onContext={() => toggle('context')}
                            />
                            {plan === null
                                ? questions.map((question, index) =>
                                      question.answer === null ? (
                                          <div
                                              key={question.id}
                                              data-focus="true"
                                              className="scroll-mt-6"
                                              {...enter(isNew(`q:${question.id}:open`))}
                                          >
                                              <OpenQuestion
                                                  key={question.id}
                                                  question={question}
                                                  index={index}
                                                  total={questions.length}
                                                  busy={busy}
                                                  onAnswer={(answer) =>
                                                      actions.answer.mutate({
                                                          questionId: question.id,
                                                          ...answer,
                                                      })
                                                  }
                                              />
                                          </div>
                                      ) : (
                                          <div
                                              key={question.id}
                                              {...enter(isNew(`q:${question.id}:done`))}
                                          >
                                              <AnsweredQuestion
                                                  question={question}
                                                  index={index}
                                                  total={questions.length}
                                              />
                                          </div>
                                      ),
                                  )
                                : null}
                            {steersBeforeRun.map((steer) => (
                                <div key={steer.id} {...enter(isNew(`steer:${steer.id}`))}>
                                    <SteerNote steer={steer} by={session.createdByName} />
                                </div>
                            ))}
                            {done && plan !== null ? (
                                <div {...enter(isNew('done'))}>
                                    <DoneMoment
                                        session={session}
                                        plan={plan}
                                        busy={busy}
                                        onSavePipeline={(name) =>
                                            actions.savePipeline.mutate({ name })
                                        }
                                        onSaveDraft={(name) => actions.saveDraft.mutate({ name })}
                                    />
                                </div>
                            ) : null}
                            {plan !== null && !running ? (
                                <div
                                    key={`plan:${plan.version}`}
                                    data-focus={state.waitingOn === 'plan' ? 'true' : undefined}
                                    className="scroll-mt-6"
                                    {...enter(isNew(`plan:${plan.version}`))}
                                >
                                    <PlanMoment
                                        session={session}
                                        plan={plan}
                                        selected={open.has('plan') ? stepId : null}
                                        busy={busy}
                                        view={view}
                                        onView={setView}
                                        map={planMap}
                                        onSelect={openStep}
                                        onRun={() => actions.act.mutate({ action: 'runPlan' })}
                                        onAskChanges={(note) =>
                                            actions.act.mutate({ action: 'askChanges', note })
                                        }
                                        onUsePipeline={() =>
                                            actions.act.mutate({ action: 'usePipeline' })
                                        }
                                    />
                                </div>
                            ) : null}
                            {plan !== null && running ? (
                                <div
                                    className={done ? 'border-t border-line pt-6' : undefined}
                                    {...enter(isNew('run'))}
                                >
                                    <RunMoment
                                        session={session}
                                        plan={plan}
                                        view={view}
                                        onView={setView}
                                        map={planMap}
                                        onOpenStep={openStep}
                                        collapsedDone={proposed !== null}
                                    />
                                </div>
                            ) : null}
                            {state.replans
                                .filter((replan) => replan.status === 'proposed')
                                .map((replan) => (
                                    <div
                                        key={replan.id}
                                        data-focus="true"
                                        className="scroll-mt-6"
                                        {...enter(isNew(`replan:${replan.id}:${replan.status}`))}
                                    >
                                        <ReplanCard
                                            session={session}
                                            replan={replan}
                                            busy={busy}
                                            onApprove={() =>
                                                actions.act.mutate({ action: 'approveReplan' })
                                            }
                                            onReject={() =>
                                                actions.act.mutate({ action: 'rejectReplan' })
                                            }
                                            onEdit={() => openStep(replan.fromStep)}
                                        />
                                    </div>
                                ))}
                            {changeSetMessages.map((message) => (
                                <section key={message.id} className="flex flex-col gap-3">
                                    <h2 className="text-caption font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                                        Library change set
                                    </h2>
                                    <ChangeSet
                                        workspaceId={workspaceId}
                                        conversationId={session.conversationId}
                                        messageId={message.id}
                                        suggestions={message.suggestions}
                                        role={role}
                                        over={
                                            message.state !== 'running' &&
                                            message.state !== 'queued'
                                        }
                                        autoApply={false}
                                    />
                                </section>
                            ))}
                            {limited ? (
                                <div {...enter(isNew('limit'))}>
                                    <LimitCard
                                        session={session}
                                        busy={busy}
                                        onAllowReplan={() =>
                                            actions.act.mutate({ action: 'allowReplan' })
                                        }
                                        onRaise={() => actions.act.mutate({ action: 'raiseLimit' })}
                                        onStop={() => actions.act.mutate({ action: 'stop' })}
                                    />
                                </div>
                            ) : null}
                            {session.plannerBusy ? (
                                <p
                                    {...enter(isNew('planner'))}
                                    role="status"
                                    className="flex items-start gap-2 text-body-lg text-muted-foreground"
                                >
                                    <Spinner className="mt-1 size-4 shrink-0 text-tile-4-text" />
                                    <span className="flex min-w-0 flex-col gap-1">
                                        <span>
                                            <span className="font-medium text-tile-4-text">
                                                Planner
                                            </span>{' '}
                                            {session.plannerStatusLine ?? 'is thinking'}
                                        </span>
                                        {session.plannerText ? (
                                            <span className="block text-text-2">
                                                {session.plannerText}
                                            </span>
                                        ) : null}
                                        <PlannerLog messageId={state.plannerMessageId} />
                                    </span>
                                </p>
                            ) : state.waitingOn === 'planner' ? (
                                <p
                                    {...enter(isNew('planner-stopped'))}
                                    className="flex items-center gap-2 rounded-[10px] bg-warn-bg px-4 py-3 text-body-lg text-warn-text"
                                >
                                    <Compass aria-hidden="true" className="size-4" />
                                    {state.plannerError ??
                                        state.plannerNote ??
                                        'The Planner stopped without a plan.'}{' '}
                                    Write to it below to go on.
                                </p>
                            ) : null}
                            {actions.act.isError ||
                            actions.answer.isError ||
                            actions.steer.isError ? (
                                <p role="alert" className="text-body text-err-text">
                                    {
                                        (
                                            actions.act.error ??
                                            actions.answer.error ??
                                            actions.steer.error
                                        )?.message
                                    }
                                </p>
                            ) : null}
                        </div>
                    </div>
                    <div className="relative mx-auto w-full max-w-[50rem] px-6 pt-2 pb-4">
                        {/* A soft fade above the composer: the flow scrolls out under it, never behind it. */}
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 -top-10 h-10 bg-gradient-to-t from-surface to-transparent"
                        />
                        <Composer
                            {...composer}
                            busy={busy}
                            onSend={(text) => actions.steer.mutate({ text })}
                        />
                    </div>
                </main>
                {open.has('plan') && plan !== null ? (
                    <PlanSheet
                        session={session}
                        plan={proposed?.plan ?? plan}
                        stepId={stepId ?? plan.steps[0]?.id ?? null}
                        overlay={overlay}
                        busy={busy}
                        onStep={setStepId}
                        tab={stepTab}
                        onTab={setStepTab}
                        onClose={() => toggle('plan')}
                        onSave={(step, instruction) =>
                            actions.editStep.mutate({ step, instruction })
                        }
                        onRevert={(step) => actions.act.mutate({ action: 'revertStep', step })}
                        onSaveDraft={(name) => actions.saveDraft.mutate({ name })}
                    />
                ) : null}
                {open.has('tests') ? (
                    <TestsSheet
                        session={session}
                        plan={plan}
                        overlay={overlay}
                        onClose={() => toggle('tests')}
                        ticketTests={renderTicketTests()}
                    />
                ) : null}
                <Palette open={palette} onOpenChange={setPalette} commands={commands} />
            </ConductorChrome>
        </ConductorLogsContext.Provider>
    );
}

/** The rail: phases before there is a running plan, then one dot per step. */
function Rail({
    session,
    onStep,
}: {
    readonly session: ConductorSessionView;
    readonly onStep: (step: string) => void;
}) {
    const plan = currentPlanOf(session);
    if (plan === null || session.state.runStartedAt === null) {
        const phase = phaseOf(session);
        return (
            <nav
                aria-label="Phases"
                className="hidden w-40 shrink-0 flex-col justify-center gap-5 ps-7 lg:flex"
            >
                {PHASES.map((name, index) => (
                    <span
                        key={name}
                        className={cx(
                            'flex items-center gap-3 text-body',
                            index === phase
                                ? 'font-semibold text-foreground'
                                : 'text-muted-foreground',
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cx(
                                'size-2 rounded-full',
                                index < phase
                                    ? 'bg-ok'
                                    : index === phase
                                      ? session.state.status === 'waiting'
                                          ? 'bg-warn'
                                          : 'bg-primary'
                                      : 'border border-faint',
                            )}
                        />
                        {name}
                    </span>
                ))}
            </nav>
        );
    }
    const views = stepViews(session, plan);
    const done = views.filter(({ state }) => state === 'done').length;
    return (
        <nav
            aria-label="Steps"
            className="hidden w-16 shrink-0 flex-col items-center justify-center gap-3 lg:flex"
        >
            {views.map((one) => (
                <button
                    key={one.step.id}
                    type="button"
                    title={one.step.title}
                    aria-label={`Step ${one.index + 1}: ${one.step.title}`}
                    onClick={() => onStep(one.step.id)}
                    className={cx(
                        'size-2.5 rounded-full',
                        one.state === 'done' && DOT_CLASS.ok,
                        one.state === 'running' && 'bg-primary motion-safe:animate-pulse',
                        one.state === 'failed' && DOT_CLASS.err,
                        one.state === 'waiting' && DOT_CLASS.warn,
                        (one.state === 'pending' || one.state === 'stopped') &&
                            'border border-faint',
                    )}
                />
            ))}
            <span className="mt-2 text-small text-faint [writing-mode:vertical-rl] rotate-180">
                {done} / {views.length}
            </span>
        </nav>
    );
}
