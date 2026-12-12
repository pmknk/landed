import { useQuery } from '@tanstack/react-query';
import {
    isTicketFinished,
    type NodeRunRecord,
    type NodeRunView,
    type Pipeline,
    type PipelineColor,
    type PushedBranch,
    type TicketDetail,
    type TicketReason,
    type TicketStatus,
} from '@landed/contracts';
import { PipelineIcon, pipelineQueries } from '@landed/web-pipeline';
import { useApiClient } from '@landed/web-shell';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { pathAheadOf, reasonText, TicketStatusBadge, titleOnMap } from '../../../entities/ticket';
import { TicketTimeline } from '../../../widgets/ticket-timeline';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { durationBetween, relativeTime } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';

export interface TicketRunsProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
}

/** One run of the ticket, current or earlier, as a card shows it. */
interface RunCard {
    readonly number: number;
    readonly current: boolean;
    readonly pipelineId: string | null;
    readonly pipelineName: string | null;
    readonly status: TicketStatus;
    readonly startedAt: string;
    readonly finishedAt: string | null;
    readonly startedBy: string | null;
    readonly reason: TicketReason | null;
    readonly pullRequests: readonly PushedBranch[];
    readonly runs: readonly NodeRunRecord[];
}

type StepState = 'done' | 'failed' | 'current' | 'notReached';

interface Step {
    readonly id: string;
    readonly title: string;
    readonly state: StepState;
}

const ACTIVE: readonly NodeRunRecord['status'][] = ['queued', 'running', 'waiting', 'stuck'];

/** "Infra / Server / Web": the blocks a block that branches may go to. */
const oneOf = (titles: readonly string[]) => titles.join(' / ');

/**
 * The blocks a run went through, in the order it first reached them, each done, failed or
 * current; for the current run, then the blocks it is still to reach as far as they are known,
 * and at a block that branches the blocks it may go to ("Infra / Server / Web").
 * Start, Done and the blocks inside flows are left out.
 */
function stepsOf(card: RunCard, ticket: TicketDetail): Step[] {
    const last = new Map<string, NodeRunRecord>();
    for (const run of card.runs) {
        if (run.kind === 'start' || run.kind === 'done' || run.nodeId.includes('/')) continue;
        last.set(run.nodeId, run);
    }
    const steps: Step[] = [...last.values()].map((run) => ({
        id: run.nodeId,
        title: run.title,
        state:
            run.status === 'passed'
                ? 'done'
                : ACTIVE.includes(run.status) && !isTicketFinished(card.status)
                  ? 'current'
                  : run.status === 'failed' || run.status === 'stuck' || run.status === 'stopped'
                    ? 'failed'
                    : 'current',
    }));
    if (card.current && !isTicketFinished(card.status)) {
        for (const ahead of pathAheadOf(ticket)) {
            const choice = ahead.nodeId.startsWith('choice:');
            const id = choice ? ahead.nodeId.slice('choice:'.length) : ahead.nodeId;
            const node = ticket.graph.nodes.find((one) => one.id === id);
            if (node === undefined || node.kind === 'done') continue;
            if (!choice && !steps.some((step) => step.id === id)) {
                steps.push({ id, title: titleOnMap(ticket, id), state: 'notReached' });
            }
            if (ahead.choices !== undefined) {
                steps.push({
                    id: `choice:${id}`,
                    title: oneOf(ahead.choices),
                    state: 'notReached',
                });
            }
        }
    }
    return steps;
}

const STEP_CLASS: Record<StepState, string> = {
    done: 'border-ok-line bg-ok-bg text-ok-text',
    failed: 'border-err-line bg-err-bg text-err-text',
    current: 'border-info-line bg-info-bg text-info-text font-semibold',
    notReached: 'border-dashed border-line-2 text-muted-foreground',
};

const STEP_LABEL: Record<StepState, string> = {
    done: 'runs.stepDone',
    failed: 'runs.stepFailed',
    current: 'runs.stepCurrent',
    notReached: 'runs.stepNotReached',
};

/** The run's path: its steps in order, as chips joined by a line. */
function RunPath({ steps, label }: { readonly steps: readonly Step[]; readonly label: string }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (steps.length === 0) {
        return <p className="text-small text-muted-foreground">{t('runs.noSteps')}</p>;
    }
    return (
        <ol aria-label={label} className="flex flex-wrap items-center gap-y-1.5">
            {steps.map((step, index) => (
                <li key={step.id} className="flex items-center">
                    {index > 0 && (
                        <span
                            aria-hidden="true"
                            className={`h-px w-3 ${step.state === 'notReached' ? 'bg-line-2' : 'bg-text-3'}`}
                        />
                    )}
                    <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-small whitespace-nowrap ${STEP_CLASS[step.state]}`}
                    >
                        {step.state === 'done' && <Check aria-hidden="true" className="size-3" />}
                        {step.state === 'failed' && <X aria-hidden="true" className="size-3" />}
                        {step.state === 'current' && (
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                        )}
                        <span className="sr-only">
                            {t(STEP_LABEL[step.state], { title: step.title })}
                        </span>
                        <span aria-hidden="true">{step.title}</span>
                    </span>
                </li>
            ))}
        </ol>
    );
}

/** One line under the path: the pull requests it opened, or who stopped it and why. */
function RunNote({ card }: { readonly card: RunCard }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const opened = card.pullRequests.filter((pr) => pr.url !== null);
    if (opened.length > 0) {
        return (
            <p className="text-small text-text-2">
                {opened.map((pr, index) => (
                    <span key={`${pr.repo}-${pr.branch}`}>
                        {index > 0 && ' · '}
                        <a
                            href={pr.url ?? undefined}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link underline underline-offset-3"
                        >
                            {t('runs.pullRequest', {
                                label: pr.number !== null ? `${pr.repo} #${pr.number}` : pr.repo,
                            })}
                        </a>
                    </span>
                ))}
            </p>
        );
    }
    const text = noteText(t, card);
    return text === null ? null : <p className="text-small text-text-2">{text}</p>;
}

function noteText(t: TFunction, card: RunCard): string | null {
    if (card.reason?.code === 'stoppedByPerson' && card.reason.by !== null) {
        return t('runs.stoppedBy', { name: card.reason.by });
    }
    if (card.reason !== null && (card.status === 'stopped' || card.status === 'stuck')) {
        return reasonText(t, card.reason);
    }
    const pushed = card.pullRequests[0];
    return pushed === undefined ? null : t('runs.pushed', { branch: pushed.branch });
}

function RunCardView({
    workspaceId,
    ticket,
    card,
    pipeline,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly card: RunCard;
    readonly pipeline: { readonly name: string; readonly color: PipelineColor };
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow();
    const finished = isTicketFinished(card.status);
    const when = relativeTime(card.startedAt, now, i18n.language);
    const duration = durationBetween(card.startedAt, card.finishedAt, now, i18n.language);
    const meta = [
        card.startedBy !== null
            ? t('runs.startedBy', { when, name: card.startedBy })
            : t('runs.started', { when }),
        finished ? t('runs.took', { duration }) : t('runs.runningFor', { duration }),
    ].join(' · ');
    const title = t('runs.run', { number: card.number });
    const header = (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PipelineIcon pipeline={pipeline} size="sm" />
            <span className="font-semibold">{pipeline.name}</span>
            <span className="text-small text-muted-foreground">{title}</span>
            <TicketStatusBadge
                status={card.status}
                waitingOn={card.current ? ticket.waitingOn : null}
            />
            <span className="ms-auto text-small text-muted-foreground">{meta}</span>
        </div>
    );
    const body = (
        <>
            <RunPath
                steps={stepsOf(card, ticket)}
                label={t('runs.pathLabel', { number: card.number })}
            />
            <RunNote card={card} />
        </>
    );
    if (card.current) {
        return (
            <li
                className="flex flex-col gap-2.5 rounded-card border border-line bg-background px-4 py-3"
                aria-current="true"
            >
                {header}
                {body}
            </li>
        );
    }
    const runs: NodeRunView[] = card.runs.map((one) => ({ ...one, statusLine: null, logTail: [] }));
    return (
        <li className="flex flex-col gap-2.5 rounded-card border border-line bg-background px-4 py-3">
            {header}
            {body}
            <details className="group">
                <summary className="cursor-pointer text-small text-link underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                    {t('runs.showTimeline', { number: card.number })}
                </summary>
                <div className="mt-3">
                    <TicketTimeline
                        workspaceId={workspaceId}
                        ticket={ticket}
                        runs={runs}
                        label={title}
                    />
                </div>
            </details>
        </li>
    );
}

/**
 * The ticket's runs, newest first: each of one pipeline, on the same branch and worktrees. A
 * card shows the pipeline, its status, when it started, who started it and how long it took,
 * its path (the blocks it passed, the one it is at and those not reached) and one line: its
 * pull requests, or who stopped it. An earlier run opens to its timeline.
 */
export function TicketRuns({ workspaceId, ticket }: TicketRunsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const list = useQuery(pipelineQueries.list(api, workspaceId, ticket.projectId));
    const byId = new Map<string, Pipeline>(
        (list.data?.pipelines ?? []).map((pipeline) => [pipeline.id, pipeline]),
    );
    const cards: RunCard[] = [
        ...(ticket.status === 'draft'
            ? []
            : [
                  {
                      number: ticket.runNumber,
                      current: true,
                      pipelineId: ticket.pipelineId,
                      pipelineName: ticket.pipelineName,
                      status: ticket.status,
                      startedAt: ticket.runStartedAt ?? ticket.createdAt,
                      finishedAt: ticket.finishedAt,
                      startedBy: ticket.runStartedBy,
                      reason: ticket.reason,
                      pullRequests: ticket.pullRequests,
                      runs: ticket.runs,
                  },
              ]),
        ...[...ticket.earlierRuns].reverse().map((run) => ({
            number: run.number,
            current: false,
            pipelineId: run.pipelineId,
            pipelineName: run.pipelineName,
            status: run.status,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt,
            startedBy: run.startedBy,
            reason: run.reason,
            pullRequests: run.pullRequests,
            runs: run.runs,
        })),
    ];
    if (cards.length === 0) return null;
    return (
        <section aria-labelledby="ticket-runs" className="flex flex-col gap-2">
            <h2 id="ticket-runs" className="text-h3">
                {t('runs.heading')}
            </h2>
            <ol className="flex flex-col gap-2">
                {cards.map((card) => {
                    const known = card.pipelineId === null ? undefined : byId.get(card.pipelineId);
                    return (
                        <RunCardView
                            key={card.number}
                            workspaceId={workspaceId}
                            ticket={ticket}
                            card={card}
                            pipeline={{
                                name: known?.name ?? card.pipelineName ?? t('runs.unknownPipeline'),
                                color: known?.color ?? 'gray',
                            }}
                        />
                    );
                })}
            </ol>
        </section>
    );
}
