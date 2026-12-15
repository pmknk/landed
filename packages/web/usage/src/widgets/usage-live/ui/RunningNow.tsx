import type { UsageLive, UsageRunningRun } from '@landed/contracts';
import { Badge, Spinner, enter, useArrivals } from '@landed/design-system';
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { SPARK } from '../../../shared/config/palette';
import { spark } from '../../../shared/lib/curve';
import { compact, elapsed, modelLabel, money } from '../../../shared/lib/format';
import { useNow } from '../../../shared/lib/useNow';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { Panel } from '../../../shared/ui/Panel';

export interface RunningNowProps {
    readonly live: UsageLive | undefined;
}

/** How long a run has gone on, moving every second on its own (the list does not redraw). */
function Elapsed({ since }: { readonly since: string }) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    const now = useNow(1000);
    const { minutes, seconds } = elapsed(since, now);
    return <span className="tabular-nums">{t('running.elapsed', { minutes, seconds })}</span>;
}

/** What a run is, in words: its ticket's key and title (linked), or the kind of work. */
function RunTitle({ run }: { readonly run: UsageRunningRun }) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    if (run.ticket !== null) {
        return (
            <Link
                to="/projects/$projectId/tickets/$ticketNumber"
                params={{
                    projectId: run.ticket.projectId,
                    ticketNumber: String(run.ticket.number),
                }}
                className="truncate font-medium text-foreground no-underline hover:underline"
            >
                <span className="me-1.5 font-mono text-mono-sm text-muted-foreground">
                    {run.ticket.key}
                </span>
                {run.ticket.title}
            </Link>
        );
    }
    const word =
        run.kind === 'askAi'
            ? run.personName
                ? t('running.askAiBy', { name: run.personName })
                : t('running.askAi')
            : run.kind === 'helpWrite'
              ? t('running.helpWrite')
              : t('running.testRun');
    return <span className="truncate font-medium">{word}</span>;
}

/**
 * "Running now": the runs going on, with what they cost so far, over a live line of the spend
 * per minute in the last hour that ends in a pulsing dot; then each run — its ticket (linked),
 * agent, model, worker and how long it has run, its tokens and turns so far, and its cost once
 * Claude Code reported one ("—" until then: Landed does not estimate prices).
 */
export function RunningNow({ live }: RunningNowProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const gradientId = `live-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const minutes = live?.minutes ?? new Array<number>(60).fill(0);
    const { line, area, points } = spark(minutes, 600, 72, 30);
    const lastY = points[points.length - 1]?.[1] ?? 70;
    const running = live?.running ?? [];
    // What the runs' finished `claude` invocations cost; unknown until one has finished.
    const known = running.filter((run) => run.costUsd !== null);
    const soFar = known.reduce((sum, run) => sum + (run.costUsd ?? 0), 0);
    // A run that starts while the page is open slides in; the ones it opened with do not.
    const isNew = useArrivals(
        running.map(({ jobId }) => jobId),
        { ready: live !== undefined },
    );
    return (
        <Panel
            heading={t('running.heading')}
            aside={
                <span className="text-small text-muted-foreground tabular-nums">
                    {known.length > 0
                        ? t('running.summary', {
                              count: running.length,
                              spend: money(soFar, locale),
                          })
                        : t('running.count', { count: running.length })}
                </span>
            }
        >
            <div
                role="img"
                aria-label={t('running.aria', {
                    total: money(live?.lastHourSpendUsd ?? 0, locale),
                })}
                className="relative h-[72px] overflow-hidden rounded-[10px] border border-ok-line bg-linear-to-b from-ok-bg/60 to-background"
            >
                <svg
                    viewBox="0 0 600 72"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="absolute inset-0 size-full"
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0" stopColor={SPARK.live} stopOpacity={0.22} />
                            <stop offset="1" stopColor={SPARK.live} stopOpacity={0} />
                        </linearGradient>
                    </defs>
                    <path d={area} fill={`url(#${gradientId})`} />
                    <path
                        d={line}
                        fill="none"
                        stroke={SPARK.live}
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                    />
                </svg>
                <span
                    aria-hidden="true"
                    className="m-pulse absolute right-0.5 size-2 rounded-full bg-ok [--pc:color-mix(in_srgb,var(--ok)_55%,transparent)]"
                    style={{ top: lastY - 4 }}
                />
                <span
                    aria-hidden="true"
                    className="absolute top-2 left-2.5 text-caption text-ok-text"
                >
                    {t('running.perMinute')}
                </span>
                <span
                    aria-hidden="true"
                    className="absolute top-2 right-2.5 text-caption font-semibold text-text-2 tabular-nums"
                >
                    {t('running.rate', {
                        value: money((live?.lastHourSpendUsd ?? 0) / 60, locale),
                    })}
                </span>
            </div>
            {running.length === 0 ? (
                <p className="text-body text-muted-foreground">{t('running.none')}</p>
            ) : (
                <ul className="m-0 flex list-none flex-col p-0">
                    {running.map((run) => (
                        <li
                            key={run.jobId}
                            {...enter(isNew(run.jobId))}
                            className="flex items-center gap-3 border-t border-line py-2.5"
                        >
                            <span
                                aria-hidden="true"
                                className="flex size-7 flex-none items-center justify-center rounded-lg bg-info-bg text-info-text"
                            >
                                <Spinner className="size-3.5" />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col leading-[18px]">
                                <RunTitle run={run} />
                                <span className="truncate text-small text-muted-foreground">
                                    {[run.agentName, modelLabel(run.model), run.workerName]
                                        .filter((part): part is string => !!part)
                                        .join(' · ')}
                                    {' · '}
                                    <Elapsed since={run.startedAt} />
                                </span>
                            </span>
                            <span className="flex flex-col items-end leading-[18px]">
                                {run.costUsd === null ? (
                                    <span
                                        className="font-semibold text-muted-foreground"
                                        title={t('running.costPendingLabel')}
                                    >
                                        <span aria-hidden="true">{t('running.costPending')}</span>
                                        <span className="sr-only">
                                            {t('running.costPendingLabel')}
                                        </span>
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                                        {run.authMode === 'subscription' && (
                                            <Badge
                                                variant="info"
                                                title={t('running.subscription')}
                                                className="font-normal"
                                            >
                                                {t('cost.subscriptionBadge')}
                                                <span className="sr-only">
                                                    {`: ${t('running.subscription')}`}
                                                </span>
                                            </Badge>
                                        )}
                                        {money(run.costUsd, locale)}
                                    </span>
                                )}
                                <span className="text-small text-muted-foreground tabular-nums">
                                    {run.tokens === null
                                        ? t('running.noTokens')
                                        : t('running.tokens', {
                                              value: compact(run.tokens, locale),
                                          })}
                                    {run.turns !== null &&
                                        ` · ${t('running.turns', { count: run.turns })}`}
                                </span>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </Panel>
    );
}
