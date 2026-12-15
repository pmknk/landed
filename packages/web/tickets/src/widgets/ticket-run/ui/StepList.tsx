import { useRef, useState } from 'react';
import type { TicketDetail } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    Spinner,
} from '@landed/design-system';
import {
    Check,
    CircleSlash,
    Ellipsis,
    GitFork,
    Hourglass,
    ListTree,
    Repeat,
    RotateCcw,
    Undo2,
    UserRound,
    X,
    Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { runAgentOf } from '../../../entities/ticket';
import { RerunStepDialog, rerunOf, type RerunKind } from '../../../features/rerun-step';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, usd } from '../../../shared/lib/time';
import { clockOf } from '../model/log';
import { ALL_STEPS, hasTries, type RunStep } from '../model/steps';

/** A step's status as a small mark: a check, a spinner, a person, a cross, or an empty ring. */
export function StepMark({
    step,
    small = false,
}: {
    readonly step: RunStep;
    readonly small?: boolean;
}) {
    const size = small ? 'size-4' : 'size-5';
    const icon = small ? 'size-2.5' : 'size-3';
    const status = step.run?.status;
    if (step.kind === 'start') {
        return (
            <span
                aria-hidden="true"
                className={`grid ${size} flex-none place-items-center text-muted-foreground`}
            >
                <Zap className={icon} />
            </span>
        );
    }
    if (status === 'passed') {
        const back = step.wentBack;
        return (
            <span
                aria-hidden="true"
                className={`grid ${size} flex-none place-items-center rounded-full ${back ? 'bg-warn-bg text-warn-text' : 'bg-ok text-white'}`}
            >
                {back ? <Repeat className={icon} /> : <Check className={icon} strokeWidth={3} />}
            </span>
        );
    }
    if (status === 'running' || status === 'queued') {
        return <Spinner aria-hidden="true" className={`${size} flex-none text-link`} />;
    }
    if (status === 'waiting') {
        return (
            <span
                aria-hidden="true"
                className={`grid ${size} flex-none place-items-center rounded-full bg-warn-bg text-warn-text`}
            >
                {step.run?.wait != null ? (
                    <Hourglass className={icon} />
                ) : (
                    <UserRound className={icon} />
                )}
            </span>
        );
    }
    if (status === 'failed' || status === 'stuck') {
        return (
            <span
                aria-hidden="true"
                className={`grid ${size} flex-none place-items-center rounded-full bg-err text-white`}
            >
                <X className={icon} strokeWidth={3} />
            </span>
        );
    }
    if (status === 'stopped') {
        return (
            <span
                aria-hidden="true"
                className={`grid ${size} flex-none place-items-center text-muted-foreground`}
            >
                <CircleSlash className={size} />
            </span>
        );
    }
    return (
        <span
            aria-hidden="true"
            className={`${size} flex-none rounded-full border border-dashed border-line-3`}
        />
    );
}

export interface StepListProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly steps: readonly RunStep[];
    readonly selected: string;
    readonly onSelect: (key: string) => void;
}

/**
 * "Path of this run": "All steps", then every step with its status, time and cost. A step's ⋯
 * menu offers "Restart step" (the step the ticket is at) or "Run from this step" (an earlier
 * one). Runs a jump left behind are greyed after the "Ran again from …" marker.
 */
export function StepList({ workspaceId, ticket, steps, selected, onSelect }: StepListProps) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = Date.now();
    const [rerun, setRerun] = useState<{ nodeId: string; kind: RerunKind } | null>(null);
    // A choice opens its dialog once the menu closed, so the dialog gets focus.
    const chosen = useRef<{ nodeId: string; kind: RerunKind } | null>(null);
    return (
        <nav aria-label={t('runTab.steps.label')} className="flex flex-col gap-1">
            <h3 className="px-2 pb-1 text-[0.6875rem] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                {t('runTab.steps.heading')}
            </h3>
            <button
                type="button"
                aria-current={selected === ALL_STEPS ? 'true' : undefined}
                onClick={() => onSelect(ALL_STEPS)}
                className="flex items-center gap-2.5 rounded-box border-l-2 border-transparent px-2.5 py-2 text-left hover:bg-muted-bg aria-[current]:border-primary aria-[current]:bg-info-bg"
            >
                <ListTree aria-hidden="true" className="size-4 flex-none text-text-2" />
                <span className="text-small font-medium">{t('runTab.steps.all')}</span>
                <span className="ml-auto text-small text-muted-foreground">
                    {t('runTab.steps.continuous')}
                </span>
            </button>
            <div aria-hidden="true" className="mx-2 my-1 border-t border-line" />
            <ol className="flex flex-col gap-0.5">
                {steps.map((step) => {
                    const run = step.run;
                    const upcoming = run === null;
                    const current = selected === step.key;
                    const tries = hasTries(ticket, step.nodeId) && step.attempt > 1;
                    const agent = run === null ? null : runAgentOf(ticket, run, step.node);
                    const agentLabel =
                        agent === null
                            ? (step.node?.agentName ?? null)
                            : agent.version === null
                              ? agent.name
                              : t('run.agentVersion', { name: agent.name, version: agent.version });
                    const by =
                        step.kind === 'start'
                            ? run !== null
                                ? clockOf(run.startedAt, i18n.language)
                                : ''
                            : (agentLabel ??
                              (step.node?.blockKind
                                  ? t(`runTab.blockKind.${step.node.blockKind}`)
                                  : step.kind === 'done'
                                    ? ''
                                    : t(`runTab.kind.${step.kind}`, { defaultValue: '' })));
                    const stoppedBy = run?.stoppedBy ?? null;
                    const sub = [
                        by,
                        stoppedBy === null
                            ? null
                            : stoppedBy.kind === 'restart'
                              ? t('rerun.restartedBy', { name: stoppedBy.by })
                              : t('rerun.stoppedByJump', { name: stoppedBy.by }),
                        run?.superseded ? t('rerun.superseded') : null,
                        run?.rerun != null && run.kind === 'agent'
                            ? t(run.rerun.fresh ? 'rerun.newSession' : 'rerun.sameSession')
                            : null,

                        run === null || step.kind === 'start' || step.kind === 'done'
                            ? null
                            : run.status === 'waiting'
                              ? run.wait !== null
                                  ? t(`run.waitingOn.${run.wait.mode}`)
                                  : t('runTab.steps.waits')
                              : durationBetween(run.startedAt, run.finishedAt, now, i18n.language),
                    ]
                        .filter(Boolean)
                        .join(' · ');
                    const content = (
                        <>
                            <StepMark step={step} />
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span
                                    className={`truncate text-small font-medium ${upcoming ? 'text-muted-foreground' : ''}`}
                                >
                                    {step.kind === 'start' ? t('runTab.steps.when') : step.title}
                                    {tries && (
                                        <span className="font-normal text-muted-foreground">
                                            {' · '}
                                            {t('runTab.steps.tryOf', {
                                                count: step.attempt,
                                                max:
                                                    maxTriesOf(ticket, step.nodeId) ?? step.attempt,
                                            })}
                                        </span>
                                    )}
                                </span>
                                {sub !== '' && (
                                    <span className="truncate text-[0.75rem] text-muted-foreground">
                                        {sub}
                                    </span>
                                )}
                                {(agent?.updatedFrom != null || agent?.removed || agent?.draft) && (
                                    <span
                                        title={t('runTab.agent.updatedTitle')}
                                        className="truncate text-[0.75rem] text-info-text"
                                    >
                                        {agent.updatedFrom != null
                                            ? t('runTab.agent.updated', {
                                                  from: agent.updatedFrom,
                                                  to: agent.version,
                                              })
                                            : agent.draft
                                              ? t('runTab.agent.draft')
                                              : t('runTab.agent.removed')}
                                    </span>
                                )}
                                {step.choices !== undefined && (
                                    <span
                                        className="text-[0.75rem] text-muted-foreground"
                                        title={t('runTab.steps.oneOfHint')}
                                    >
                                        {t('runTab.steps.thenOneOf', {
                                            list: step.choices.join(' · '),
                                        })}
                                    </span>
                                )}
                            </span>
                            {run !== null && run.costUsd !== null && run.costUsd > 0 && (
                                <span className="text-[0.75rem] text-muted-foreground tabular-nums">
                                    {usd(run.costUsd, i18n.language)}
                                </span>
                            )}
                        </>
                    );
                    if (step.choices !== undefined && step.title === '') {
                        return (
                            <li
                                key={step.key}
                                className="flex items-start gap-2.5 px-2.5 py-2"
                                title={t('runTab.steps.oneOfHint')}
                            >
                                <GitFork
                                    aria-hidden="true"
                                    className="mt-0.5 size-5 flex-none p-0.5 text-muted-foreground"
                                />
                                <span className="text-small text-muted-foreground">
                                    {t('runTab.steps.oneOf', { list: step.choices.join(' · ') })}
                                </span>
                            </li>
                        );
                    }
                    const action = run === null ? null : rerunOf(ticket, run);
                    const jump =
                        run?.rerun?.kind === 'runFrom' ? (
                            <li
                                key={`jump:${step.key}`}
                                className="my-1 flex items-center gap-2 rounded-box border border-dashed border-info-line bg-info-bg/50 px-2.5 py-1.5 text-[0.75rem] text-info-text"
                            >
                                <Undo2 aria-hidden="true" className="size-3.5 flex-none" />
                                <span>
                                    {t('rerun.jump', { step: step.title, name: run.rerun.by })}
                                </span>
                            </li>
                        ) : null;
                    return [
                        jump,
                        <li
                            key={step.key}
                            className={`flex items-start gap-1 ${run?.superseded ? 'opacity-55' : ''}`}
                        >
                            {upcoming ? (
                                <div className="flex flex-1 items-start gap-2.5 px-2.5 py-2">
                                    {content}
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    aria-current={current ? 'step' : undefined}
                                    onClick={() => onSelect(step.key)}
                                    className="flex min-w-0 flex-1 items-start gap-2.5 rounded-box border-l-2 border-transparent px-2.5 py-2 text-left hover:bg-muted-bg aria-[current]:border-primary aria-[current]:bg-info-bg"
                                >
                                    {content}
                                </button>
                            )}
                            {action !== null && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="mt-1 flex-none"
                                            aria-label={t('rerun.stepActions', {
                                                step: step.title,
                                            })}
                                        >
                                            <Ellipsis aria-hidden="true" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align="end"
                                        onCloseAutoFocus={(event) => {
                                            const picked = chosen.current;
                                            if (picked === null) return;
                                            chosen.current = null;
                                            event.preventDefault();
                                            setRerun(picked);
                                        }}
                                    >
                                        <DropdownMenuItem
                                            onSelect={() => {
                                                chosen.current = {
                                                    nodeId: step.nodeId,
                                                    kind: action,
                                                };
                                            }}
                                        >
                                            {action === 'restart' ? (
                                                <RotateCcw aria-hidden="true" />
                                            ) : (
                                                <Undo2 aria-hidden="true" />
                                            )}
                                            {action === 'restart'
                                                ? t('rerun.restart.button')
                                                : t('rerun.runFrom.menu')}
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </li>,
                    ];
                })}
            </ol>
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
        </nav>
    );
}

/** How many tries a block that loops may have: its wire back's max, plus the first run. */
function maxTriesOf(ticket: TicketDetail, nodeId: string): number | null {
    const edge = ticket.graph.edges.find((one) => one.target === nodeId && one.maxLoops !== null);
    if (edge === undefined || edge.maxLoops === null) return null;
    return edge.maxLoops + 1;
}
