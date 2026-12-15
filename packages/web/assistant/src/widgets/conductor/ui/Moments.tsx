import type {
    ConductorQuestion,
    ConductorReplan,
    ConductorSessionView,
    ConductorSteer,
} from '@landed/contracts';
import { Button } from '@landed/design-system';
import {
    Check,
    CheckCircle2,
    Compass,
    Folder,
    Hash,
    ListChecks,
    Pencil,
    Workflow,
    X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { clock, estimate, usd } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';
import { Kbd } from './Kbd';
import { PlannerLog } from './PlannerLog';
import { MomentLabel, PlaceChip, StepAvatar } from './parts';

/** The person's initials, for the goal's avatar. */
const initials = (name: string): string =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? '')
        .join('');

export function GoalMoment({ session }: { readonly session: ConductorSessionView }) {
    const { state } = session;
    const at = state.moments.find(({ kind }) => kind === 'goal')?.at ?? session.createdAt;
    return (
        <section className="flex flex-col gap-3">
            <MomentLabel at={at}>Your goal</MomentLabel>
            <div className="flex gap-3">
                <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[0.625rem] font-semibold text-primary-foreground"
                >
                    {initials(session.createdByName)}
                </span>
                <div className="flex min-w-0 flex-col gap-2">
                    <p className="text-[1.0625rem] leading-7 whitespace-pre-wrap text-text-2">
                        {state.goal}
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {state.jiraKey ? (
                            <span className="rounded-[5px] bg-muted-bg px-2 py-0.5 text-small">
                                {state.jiraKey} · Jira
                            </span>
                        ) : null}
                        {state.designUrl ? (
                            <span className="rounded-[5px] bg-muted-bg px-2 py-0.5 text-small">
                                Figma · design
                            </span>
                        ) : null}
                    </div>
                </div>
            </div>
        </section>
    );
}

const READ_ICON = [ListChecks, Hash, Folder, Folder, Workflow];

export function UnderstoodMoment({
    session,
    collapsed,
    onContext,
}: {
    readonly session: ConductorSessionView;
    readonly collapsed: boolean;
    readonly onContext: () => void;
}) {
    const [open, setOpen] = useState(false);
    const understanding = session.state.understanding;
    const planning = session.state.status === 'planning' && understanding === null;
    if (understanding === null && !planning) return null;
    const answers = session.state.questions
        .filter(({ answer }) => answer !== null)
        .map(({ choices, answer }) =>
            answer?.skipped
                ? 'decided by the Planner'
                : answer?.choice !== null && answer?.choice !== undefined
                  ? (choices[answer.choice]?.label ?? '')
                  : (answer?.text ?? ''),
        );
    if (collapsed && !open && understanding !== null) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex w-full items-center gap-2 border-b border-line pb-3 text-start text-body text-faint hover:text-muted-foreground"
            >
                <CheckCircle2 aria-hidden="true" className="size-4 text-ok" />
                <span className="min-w-0 flex-1 truncate">
                    Understood · {understanding.criteria.length} criteria
                    {answers.length > 0
                        ? ` · ${answers.length} answer${answers.length === 1 ? '' : 's'}: ${answers.join(', ')}`
                        : ''}
                </span>
                <span className="text-small">Show</span>
            </button>
        );
    }
    return (
        <section className="flex flex-col gap-3">
            <MomentLabel at={understanding?.at ?? null}>Understanding</MomentLabel>
            {understanding === null ? (
                <>
                    <h3 className="text-[1.75rem] leading-9 font-semibold">Reading the context</h3>
                    <p className="text-body-lg text-muted-foreground">
                        A few seconds. You can keep typing; I’ll take it into account.
                    </p>
                </>
            ) : (
                <>
                    <h3 className="text-[1.375rem] leading-8 font-semibold">
                        {understanding.summary}
                    </h3>
                    {understanding.detail ? (
                        <p className="text-body-lg text-text-2">{understanding.detail}</p>
                    ) : null}
                    {understanding.criteria.length > 0 ? (
                        <ol className="flex flex-col gap-1.5 ps-1">
                            {understanding.criteria.map((criterion, index) => (
                                <li key={criterion} className="flex gap-3 text-body-lg">
                                    <span className="w-4 shrink-0 text-end text-faint tabular-nums">
                                        {index + 1}
                                    </span>
                                    {criterion}
                                </li>
                            ))}
                        </ol>
                    ) : null}
                    <ul className="flex flex-col gap-2.5 pt-1">
                        {understanding.read.map((one, index) => {
                            const Icon = READ_ICON[index % READ_ICON.length] ?? Folder;
                            return (
                                <li
                                    key={one.label}
                                    className="flex items-center gap-3 text-body-lg"
                                >
                                    <Check aria-hidden="true" className="size-4 text-ok" />
                                    <Icon
                                        aria-hidden="true"
                                        className="size-4 text-muted-foreground"
                                    />
                                    <span className="font-medium">{one.label}</span>
                                    <span className="truncate text-muted-foreground">
                                        {one.detail}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                    {understanding.memories.length > 0 ? (
                        <p className="flex flex-wrap items-center gap-2 text-body text-text-2">
                            <span className="text-muted-foreground">Memory used:</span>
                            {understanding.memories.map((memory) => (
                                <span
                                    key={memory.name}
                                    title={memory.why}
                                    className="rounded-[5px] bg-tile-4 px-1.5 text-tile-4-text"
                                >
                                    {memory.name}
                                </span>
                            ))}
                        </p>
                    ) : null}
                    {understanding.inventory ? (
                        <button
                            type="button"
                            onClick={onContext}
                            className="self-start text-body text-link hover:underline"
                        >
                            {understanding.inventory} <Kbd>⌘1</Kbd>
                        </button>
                    ) : null}
                    <PlannerLog at={understanding.at} />
                </>
            )}
        </section>
    );
}

export function AnsweredQuestion({
    question,
    index,
    total,
}: {
    readonly question: ConductorQuestion;
    readonly index: number;
    readonly total: number;
}) {
    const answer = question.answer;
    if (answer === null) return null;
    const said = answer.skipped
        ? 'Decided by the Planner'
        : answer.choice !== null
          ? (question.choices[answer.choice]?.label ?? '')
          : (answer.text ?? '');
    return (
        <section className="flex flex-col gap-2">
            <MomentLabel at={question.askedAt}>
                Question {index + 1} of {total}
            </MomentLabel>
            <div className="flex items-center gap-3 rounded-[10px] bg-muted-bg px-4 py-3 text-body-lg">
                <Check aria-hidden="true" className="size-4 text-ok" />
                <span className="text-muted-foreground">{question.question}</span>
                <span className="font-medium">{said}</span>
                {answer.text && answer.choice !== null ? (
                    <span className="truncate text-muted-foreground">“{answer.text}”</span>
                ) : null}
            </div>
        </section>
    );
}

export function OpenQuestion({
    question,
    index,
    total,
    busy,
    onAnswer,
}: {
    readonly question: ConductorQuestion;
    readonly index: number;
    readonly total: number;
    readonly busy: boolean;
    readonly onAnswer: (answer: {
        choice: number | null;
        text: string | null;
        skip: boolean;
    }) => void;
}) {
    const suggested = question.choices.findIndex(({ suggested: one }) => one);
    const [choice, setChoice] = useState<number | null>(suggested >= 0 ? suggested : null);
    const [text, setText] = useState('');
    const id = useId();
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT') return;
            const n = Number(event.key);
            if (Number.isInteger(n) && n >= 1 && n <= question.choices.length) setChoice(n - 1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [question.choices.length]);
    return (
        <section className="flex flex-col gap-4" aria-labelledby={id}>
            <MomentLabel
                at={question.askedAt}
                right={<span aria-hidden="true" className="size-1.5 rounded-full bg-warn" />}
            >
                Question {index + 1} of {total} · Waiting for you
            </MomentLabel>
            <h3 id={id} className="text-[1.5rem] leading-8 font-semibold">
                {question.question}
            </h3>
            {question.context ? (
                <p className="text-body-lg text-text-2">{question.context}</p>
            ) : null}
            <div role="radiogroup" aria-labelledby={id} className="flex flex-col gap-3">
                {question.choices.map((one, n) => (
                    <button
                        key={one.label}
                        type="button"
                        role="radio"
                        aria-checked={choice === n}
                        onClick={() => setChoice(n)}
                        className={cx(
                            'flex items-start gap-4 rounded-[12px] border bg-background px-5 py-4 text-start focus-visible:shadow-focus focus-visible:outline-none',
                            choice === n
                                ? 'border-primary bg-info-bg/60 shadow-[0_0_0_1px_var(--primary)]'
                                : 'border-line-2 hover:border-line-3',
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cx(
                                'mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-[7px] border text-body font-medium',
                                choice === n
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-line-2 text-muted-foreground',
                            )}
                        >
                            {n + 1}
                        </span>
                        <span className="flex flex-col gap-0.5">
                            <span className="flex items-center gap-2 text-[1.0625rem] font-medium">
                                {one.label}
                                {one.suggested ? (
                                    <span className="text-small font-normal text-link">
                                        Suggested
                                    </span>
                                ) : null}
                            </span>
                            {one.detail ? (
                                <span className="text-body-lg text-muted-foreground">
                                    {one.detail}
                                </span>
                            ) : null}
                        </span>
                    </button>
                ))}
            </div>
            <label className="flex items-center gap-3 rounded-[12px] border border-dashed border-line-2 px-5 py-3 text-body-lg">
                <Pencil aria-hidden="true" className="size-4 text-faint" />
                <span className="sr-only">Or answer in your own words</span>
                <input
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    placeholder="Or answer in your own words…"
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
                />
            </label>
            <div className="flex items-center gap-4">
                <Button
                    size="lg"
                    disabled={busy || (choice === null && text.trim() === '')}
                    onClick={() => onAnswer({ choice, text: text.trim() || null, skip: false })}
                >
                    Answer
                </Button>
                <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => onAnswer({ choice: null, text: null, skip: true })}
                >
                    Skip — decide for me
                </Button>
                <span className="ms-auto hidden items-center gap-1 text-small text-faint sm:flex">
                    {question.choices.map((_, n) => (
                        <Kbd key={n}>{n + 1}</Kbd>
                    ))}
                    choose
                </span>
            </div>
        </section>
    );
}

/** A steer: the person's words, the Planner's acknowledgement and the rules it added. */
export function SteerNote({ steer, by }: { readonly steer: ConductorSteer; readonly by: string }) {
    return (
        <div className="flex flex-col gap-2 rounded-[12px] bg-muted-bg px-4 py-3">
            <div className="flex items-center gap-2 text-body-lg">
                <span
                    aria-hidden="true"
                    className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-[0.5625rem] font-semibold text-primary-foreground"
                >
                    {initials(by)}
                </span>
                <span className="text-muted-foreground">{steer.by === by ? 'You' : steer.by}</span>
                <span className="font-medium">{steer.text}</span>
                <time className="ms-auto text-small text-faint">{clock(steer.at)}</time>
            </div>
            <p className="flex gap-2 ps-1 text-body-lg">
                <Compass aria-hidden="true" className="mt-1 size-4 shrink-0 text-tile-4-text" />
                <span>
                    <span className="font-medium text-tile-4-text">Planner </span>
                    {steer.ack ?? <span className="text-faint">reading your steer…</span>}
                </span>
            </p>
            {steer.rules.length > 0 ? (
                <div className="flex flex-wrap gap-3 ps-7 text-small text-text-2">
                    {steer.rules.map((rule) => (
                        <span
                            key={`${rule.step}-${rule.text}`}
                            className="inline-flex items-center gap-1"
                        >
                            <span aria-hidden="true">⊘</span>
                            {rule.title} · {rule.text}
                        </span>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

/** Three small meters: what approving a change does to the limits. */
function Meters({
    session,
    replan,
}: {
    readonly session: ConductorSessionView;
    readonly replan: ConductorReplan;
}) {
    const { limits } = session.state;
    const used = session.state.replans.filter(
        ({ status }) => status === 'approved' || status === 'autoApplied',
    ).length;
    const estimate = replan.plan.steps.reduce((sum, step) => sum + (step.estimateUsd ?? 0), 0);
    const rows = [
        {
            label: 'Steps',
            value: `${replan.plan.steps.length} of ${limits.maxSteps}`,
            share: replan.plan.steps.length / limits.maxSteps,
            tone: 'bg-warn',
        },
        {
            label: 'Replans',
            value: `${used + 1} of ${limits.maxReplans}`,
            share: (used + 1) / Math.max(1, limits.maxReplans),
            tone: 'bg-primary',
        },
        {
            label: 'Budget',
            value: `~${usd(Math.max(session.costUsd, estimate * 0.6))} of ${usd(limits.budgetUsd)}`,
            share: Math.max(session.costUsd, estimate * 0.6) / limits.budgetUsd,
            tone: 'bg-primary',
        },
    ];
    return (
        <div className="grid grid-cols-1 gap-3 text-body sm:grid-cols-3">
            {rows.map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                    <span className="text-muted-foreground">{row.label}</span>
                    <span
                        aria-hidden="true"
                        className="h-1 flex-1 overflow-hidden rounded-full bg-line"
                    >
                        <span
                            className={cx(
                                'block h-full rounded-full transition-[width] duration-300 ease-[var(--ease-out)]',
                                row.tone,
                            )}
                            style={{ width: `${Math.min(100, row.share * 100)}%` }}
                        />
                    </span>
                    <span className="tabular-nums">{row.value}</span>
                </div>
            ))}
        </div>
    );
}

export function ReplanCard({
    session,
    replan,
    busy,
    onApprove,
    onReject,
    onEdit,
}: {
    readonly session: ConductorSessionView;
    readonly replan: ConductorReplan;
    readonly busy: boolean;
    readonly onApprove: () => void;
    readonly onReject: () => void;
    readonly onEdit: () => void;
}) {
    const changed = new Map(replan.changes.map((change) => [change.step, change]));
    const proposed = replan.status === 'proposed';
    return (
        <section
            className={cx(
                'flex flex-col gap-4 rounded-[14px] border px-5 py-4',
                proposed ? 'border-warn-line bg-background' : 'border-line bg-background',
            )}
        >
            <MomentLabel at={replan.createdAt}>
                <span className={proposed ? 'text-warn-text' : undefined}>
                    {proposed
                        ? 'Proposed change'
                        : replan.status === 'rejected'
                          ? 'Rejected change'
                          : 'Applied change'}{' '}
                    · replan {replan.number} of {session.state.limits.maxReplans}
                </span>
            </MomentLabel>
            <h3 className="text-[1.25rem] leading-7 font-semibold">{replan.title}</h3>
            <p className="text-body-lg text-text-2">{replan.reason}</p>
            <PlannerLog at={replan.createdAt} />
            {replan.evidence ? (
                <p className="border-s-2 border-err ps-3 text-body text-text-2">
                    {replan.evidence}
                </p>
            ) : null}
            <ol className="flex flex-col gap-1.5">
                {replan.plan.steps.map((step, index) => {
                    const change = changed.get(step.id);
                    if (change === undefined && !proposed) return null;
                    return (
                        <li
                            key={step.id}
                            className={cx(
                                'flex items-start gap-3 rounded-[10px] px-3 py-2',
                                change?.type === 'add' && 'border border-ok-line bg-ok-bg/70',
                                change?.type === 'change' &&
                                    'border border-warn-line bg-warn-bg/70',
                                change === undefined && 'opacity-55',
                            )}
                        >
                            <StepAvatar step={step} size="sm" />
                            <span className="w-4 pt-0.5 text-end text-body text-faint tabular-nums">
                                {index + 1}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold">{step.title}</span>
                                    <span className="text-body text-muted-foreground">
                                        {step.agentName}
                                    </span>
                                    <PlaceChip
                                        place={step.place}
                                        repo={step.repos?.[0] ?? null}
                                        worker={session.workerName}
                                    />
                                    {change?.type === 'add' ? (
                                        <span className="text-small font-semibold text-ok-text">
                                            + new
                                        </span>
                                    ) : null}
                                    {change?.type === 'change' ? (
                                        <span className="text-small font-semibold text-warn-text">
                                            ~ changed
                                        </span>
                                    ) : null}
                                </span>
                                {change !== undefined ? (
                                    <span className="text-body text-text-2">
                                        {step.instruction}
                                    </span>
                                ) : null}
                            </span>
                            <span className="text-body text-faint">
                                {estimate(step.estimateMinutes)}
                            </span>
                        </li>
                    );
                })}
                {replan.changes
                    .filter(({ type }) => type === 'remove')
                    .map((change) => (
                        <li
                            key={change.step}
                            className="flex items-center gap-2 rounded-[10px] border border-err-line bg-err-bg/60 px-3 py-2 text-body line-through"
                        >
                            − {change.title}
                        </li>
                    ))}
            </ol>
            {proposed ? (
                <>
                    <Meters session={session} replan={replan} />
                    <div className="flex flex-wrap items-center gap-2">
                        <Button onClick={onApprove} disabled={busy}>
                            <Check aria-hidden="true" />
                            Approve change
                        </Button>
                        <Button variant="secondary" onClick={onReject} disabled={busy}>
                            <X aria-hidden="true" />
                            Reject
                        </Button>
                        <Button variant="ghost" onClick={onEdit}>
                            <Pencil aria-hidden="true" />
                            Edit
                        </Button>
                        <span className="ms-auto text-body text-faint">
                            Reject keeps plan v{session.state.currentPlan} and waits
                        </span>
                    </div>
                </>
            ) : (
                <p className="text-body text-muted-foreground">
                    {replan.status === 'rejected' ? 'Rejected' : 'Approved'} by{' '}
                    {replan.decidedBy ?? '—'}
                    {replan.decidedAt ? ` · ${clock(replan.decidedAt)}` : ''}
                </p>
            )}
        </section>
    );
}

export function LimitCard({
    session,
    busy,
    onAllowReplan,
    onRaise,
    onStop,
}: {
    readonly session: ConductorSessionView;
    readonly busy: boolean;
    readonly onAllowReplan: () => void;
    readonly onRaise: () => void;
    readonly onStop: () => void;
}) {
    const { limits, limitHit } = session.state;
    const used = session.state.replans.filter(
        ({ status }) => status === 'approved' || status === 'autoApplied',
    ).length;
    const title = {
        replans: `Replans ${used} of ${limits.maxReplans} used`,
        steps: `The change needs more than ${limits.maxSteps} steps`,
        budget: `Budget ${usd(session.costUsd)} of ${usd(limits.budgetUsd)} spent`,
        time: `${limits.maxMinutes} minutes are up`,
    }[limitHit ?? 'replans'];
    return (
        <section className="flex flex-col gap-3 rounded-[14px] border border-err-line bg-err-bg/50 px-5 py-4">
            <MomentLabel>A limit is reached</MomentLabel>
            <h3 className="text-[1.125rem] font-semibold">{title}</h3>
            <p className="text-body-lg text-text-2">The run waits for you, in every mode.</p>
            <div className="flex flex-wrap gap-2">
                {limitHit === 'replans' ? (
                    <Button variant="secondary" onClick={onAllowReplan} disabled={busy}>
                        + Allow 1 more replan
                    </Button>
                ) : (
                    <Button variant="secondary" onClick={onRaise} disabled={busy}>
                        Raise the limit
                    </Button>
                )}
                <Button variant="ghost" onClick={onStop} disabled={busy}>
                    Stop run
                </Button>
            </div>
        </section>
    );
}
