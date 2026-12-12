import type { UsageKpi, UsageLive, UsageSummary } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SPARK } from '../../../shared/config/palette';
import { compact, count, money, percent } from '../../../shared/lib/format';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { CostInfo } from '../../../shared/ui/CostInfo';
import { Sparkline } from '../../../shared/ui/Sparkline';

export interface UsageKpisProps {
    readonly summary: UsageSummary;
    readonly live: UsageLive | undefined;
}

/** The change on the period before, as a whole percent; null when there is nothing to compare. */
function deltaOf(kpi: UsageKpi): number | null {
    if (kpi.value === null || kpi.previous === null || kpi.previous === 0) return null;
    return (kpi.value - kpi.previous) / kpi.previous;
}

interface CardProps {
    readonly label: string;
    readonly value: string;
    readonly sub: string;
    readonly delta?: number | null;
    readonly spark: readonly number[];
    readonly live?: boolean;
    /** Beside the label: an info button. */
    readonly info?: ReactNode;
    /** Under the value, before the line under: small badges. */
    readonly badges?: ReactNode;
}

/** One headline: label (and the change on the period before), value, a line under, a sparkline. */
function KpiCard({
    label,
    value,
    sub,
    delta = null,
    spark,
    live = false,
    info,
    badges,
}: CardProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const up = delta !== null && delta >= 0;
    const shown = delta === null ? '' : percent(Math.abs(delta), i18n.language);
    // Under half a percent either way reads as no change: no arrow.
    const flat = delta !== null && Math.abs(delta) < 0.005;
    const deltaText = flat ? t('kpi.same') : t(up ? 'kpi.up' : 'kpi.down', { value: shown });
    return (
        <li
            className={`flex min-w-0 flex-col overflow-hidden rounded-box border ${
                live ? 'border-ok-line bg-ok-bg/40' : 'border-line bg-background'
            }`}
        >
            <div className="flex items-center gap-1.5 px-4 pt-4">
                {live && (
                    <span aria-hidden="true" className="m-pulse size-[7px] rounded-full bg-ok" />
                )}
                <span
                    className={`text-small font-medium ${live ? 'text-ok-text' : 'text-muted-foreground'}`}
                >
                    {label}
                </span>
                {info}
                {delta !== null && (
                    <span
                        className="ms-auto inline-flex h-5 items-center gap-0.5 rounded-full bg-muted-bg px-1.5 text-caption font-semibold text-text-2 tabular-nums"
                        title={deltaText}
                    >
                        {flat ? null : up ? (
                            <ArrowUpRight
                                aria-hidden="true"
                                className="size-2.5"
                                strokeWidth={2.5}
                            />
                        ) : (
                            <ArrowDownRight
                                aria-hidden="true"
                                className="size-2.5"
                                strokeWidth={2.5}
                            />
                        )}
                        <span className="sr-only">{deltaText}</span>
                        <span aria-hidden="true">{shown}</span>
                    </span>
                )}
            </div>
            <div className="px-4 pt-1 text-[1.75rem] leading-[2.125rem] font-semibold tracking-[-0.02em] tabular-nums">
                {value}
            </div>
            {badges}
            <div className="truncate px-4 pt-0.5 text-small text-muted-foreground">{sub}</div>
            <Sparkline
                values={spark}
                color={live ? SPARK.live : SPARK.neutral}
                className="mt-2.5"
            />
        </li>
    );
}

/** "Subscription" and "N partial" under the cost, when the period has such runs. */
function CostBadges({ summary }: { readonly summary: UsageSummary }) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    const { subscriptionRuns, partialRuns } = summary.costBasis;
    if (subscriptionRuns === 0 && partialRuns === 0) return null;
    return (
        <div className="flex flex-wrap gap-1.5 px-4 pt-1">
            {subscriptionRuns > 0 && (
                <Badge
                    variant="info"
                    title={t('cost.subscriptionRuns', { count: subscriptionRuns })}
                >
                    {t('cost.subscriptionBadge')}
                    <span className="sr-only">
                        {`: ${t('cost.subscriptionRuns', { count: subscriptionRuns })}`}
                    </span>
                </Badge>
            )}
            {partialRuns > 0 && (
                <Badge variant="warn" title={t('cost.partialRuns', { count: partialRuns })}>
                    {t('cost.partialBadge', { count: partialRuns })}
                    <span className="sr-only">
                        {`: ${t('cost.partialRuns', { count: partialRuns })}`}
                    </span>
                </Badge>
            )}
        </div>
    );
}

/**
 * The five headline cards: spent, tokens, Claude runs and spend per finished ticket over the
 * period, each against the period before with a sparkline per bucket; and the live card, the
 * last 60 minutes with the runs going now.
 */
export function UsageKpis({ summary, live }: UsageKpisProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const { kpis } = summary;
    const vs = summary.range === 'today' ? t('kpi.vsYesterday') : t('kpi.vsPrevious');
    const running = live?.running.length ?? 0;
    return (
        <ul
            aria-label={t('kpi.label')}
            className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3"
        >
            <KpiCard
                label={t('kpi.spent')}
                info={<CostInfo pricesAsOf={summary.costBasis.pricesAsOf} />}
                badges={<CostBadges summary={summary} />}
                value={money(kpis.spendUsd.value ?? 0, locale)}
                sub={vs}
                delta={deltaOf(kpis.spendUsd)}
                spark={kpis.spendUsd.spark}
            />
            <KpiCard
                label={t('kpi.tokens')}
                value={
                    kpis.tokens.value === null ? t('unknown') : compact(kpis.tokens.value, locale)
                }
                sub={
                    kpis.cacheReadShare === null
                        ? t('kpi.noTokens')
                        : t('kpi.cacheShare', { value: percent(kpis.cacheReadShare, locale) })
                }
                delta={deltaOf(kpis.tokens)}
                spark={kpis.tokens.spark}
            />
            <KpiCard
                label={t('kpi.runs')}
                value={count(kpis.runs.value ?? 0, locale)}
                sub={t('kpi.turns', { count: kpis.turns, formatted: count(kpis.turns, locale) })}
                delta={deltaOf(kpis.runs)}
                spark={kpis.runs.spark}
            />
            <KpiCard
                label={t('kpi.perTicket')}
                value={
                    kpis.perFinishedTicketUsd.value === null
                        ? t('unknown')
                        : money(kpis.perFinishedTicketUsd.value, locale)
                }
                sub={
                    kpis.finishedTickets === 0
                        ? t('kpi.noTicketsDone')
                        : t('kpi.ticketsDone', { count: kpis.finishedTickets })
                }
                delta={deltaOf(kpis.perFinishedTicketUsd)}
                spark={kpis.perFinishedTicketUsd.spark}
            />
            <KpiCard
                live
                label={t('kpi.lastHour')}
                value={money(live?.lastHourSpendUsd ?? 0, locale)}
                sub={t('kpi.runningNow', { count: running })}
                spark={live?.minutes ?? []}
            />
        </ul>
    );
}
