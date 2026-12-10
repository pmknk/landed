import { useQuery } from '@tanstack/react-query';
import type { NodeRunStatus, NodeRunView, RunEvent, TicketDetail } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import {
    Check,
    Clock,
    Flag,
    Loader,
    RotateCcw,
    ShieldAlert,
    Square,
    UserRound,
    X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { inboxQueries } from '../../../entities/inbox';
import { AnswerQuestion } from '../../../features/answer-question';
import { ResolveStuck } from '../../../features/resolve-stuck';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataText } from '../../../shared/lib/data-text';
import { durationBetween, usd } from '../../../shared/lib/time';
import { useNow } from '../../../shared/lib/useNow';
import { NodeKindIcon } from '../../../shared/ui/NodeKindIcon';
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
}

/**
 * The ticket's timeline: every run of a block, in the order they started — the block's title,
 * kind and status, how long it took and which try it was, who decided, the output it chose
 * with its data, what it cost and how many turns, what went wrong and the last lines of its
 * log. The run that waits on a person holds the answer or the decision, in place.
 */
export function TicketTimeline({ workspaceId, ticket }: TicketTimelineProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const runs = ticket.runs.filter(({ kind }) => kind !== 'start');
    return (
        <ol aria-label={t('ticket.timeline')} className="flex flex-col gap-3">
            {runs.map((run, index) => (
                <RunItem
                    key={run.id}
                    workspaceId={workspaceId}
                    ticket={ticket}
                    run={run}
                    last={index === runs.length - 1}
                />
            ))}
        </ol>
    );
}

function RunItem({
    workspaceId,
    ticket,
    run,
    last,
}: {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    readonly run: NodeRunView;
    readonly last: boolean;
}) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const now = useNow(1_000);
    const node = ticket.nodes.find(({ id }) => id === run.nodeId);
    const look = LOOK[run.status];
    const Mark = look.icon;
    const output = node?.outputs.find(({ key }) => key === run.output);
    const openItemId =
        run.inboxItemId !== null && ticket.openInboxItemIds.includes(run.inboxItemId)
            ? run.inboxItemId
            : null;
    const needsPerson = openItemId !== null;
    const live = run.status === 'running' || run.status === 'queued';
    const data = Object.entries(run.data ?? {});
    const meta = [
        durationBetween(run.startedAt, run.finishedAt, now, i18n.language),
        run.attempt > 1 ||
        ticket.runs.some((other) => other.nodeId === run.nodeId && other.attempt > 1)
            ? t('run.try', { count: run.attempt })
            : null,
        run.decidedBy ? t('run.decidedBy', { name: run.decidedBy }) : null,
        run.kind === 'agent' && node?.agentName && node.agentVersion !== null
            ? t('run.agentVersion', { name: node.agentName, version: node.agentVersion })
            : null,
    ].filter((part): part is string => part !== null);

    return (
        <li
            id={`run-item-${run.id}`}
            data-node-id={run.nodeId}
            className="relative flex scroll-mt-20 gap-3.5 rounded-card transition-[box-shadow] duration-300 data-[flash=true]:shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_25%,transparent)]"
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
                    className={`absolute -right-1.5 -bottom-1.5 flex size-4.5 items-center justify-center rounded-full border-2 border-background text-background ${look.mark}`}
                >
                    <Mark
                        className={`size-2.5 ${run.status === 'running' ? 'motion-safe:animate-spin' : ''}`}
                        strokeWidth={3}
                    />
                </span>
            </span>
            <article
                aria-labelledby={`run-${run.id}`}
                tabIndex={-1}
                className={`flex min-w-0 flex-1 flex-col gap-2.5 rounded-card border px-4.5 py-3.5 outline-none focus-visible:outline-2 focus-visible:outline-primary ${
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
                            {t(`run.status.${run.status}`)}
                        </span>
                        <span className="sr-only">{t(`kind.${run.kind}`)}</span>
                    </h3>
                    <p className="text-small text-muted-foreground">{meta.join(' · ')}</p>
                </header>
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
                                <dd className="min-w-0 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
                                    {dataText(value)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                )}
                {run.events.length > 0 && <RunEvents events={run.events} />}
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
                            <p className="whitespace-pre-wrap text-foreground">
                                {item.data.question}
                            </p>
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
