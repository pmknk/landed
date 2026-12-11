import type {
    UsageAmounts,
    UsageMetric,
    UsageSeries,
    UsageSplit,
    UsageSummary,
} from '@landed/contracts';
import {
    Button,
    SegmentedControl,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    useTheme,
} from '@landed/design-system';
import { ChartLine, Table2 } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { seriesLabel } from '../../../entities/usage';
import { seriesColor } from '../../../shared/config/palette';
import { niceScale, stackedBands } from '../../../shared/lib/curve';
import { axisValue, metricValue } from '../../../shared/lib/format';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { Panel } from '../../../shared/ui/Panel';

export interface UsageChartProps {
    readonly summary: UsageSummary;
}

/** The plot's drawing box; the SVG stretches it to the plot's width, its height is kept. */
const W = 1000;
const H = 260;

const valueOf = (point: UsageAmounts | undefined, metric: UsageMetric): number => {
    if (point === undefined) return 0;
    if (metric === 'spend') return point.spendUsd;
    if (metric === 'tokens') return point.tokens ?? 0;
    return point.runs;
};

/** The bucket names: the tooltip's and the table's, and the x axis' few. */
function useBucketLabels(summary: UsageSummary) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    return useMemo(() => {
        const locale = i18n.language;
        const timeZone = summary.timeZone;
        const hour = new Intl.DateTimeFormat(locale, {
            timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        });
        const day = new Intl.DateTimeFormat(locale, {
            timeZone,
            weekday: 'short',
            month: 'short',
            day: 'numeric',
        });
        const short = new Intl.DateTimeFormat(locale, { timeZone, month: 'short', day: 'numeric' });
        const weekDay = new Intl.DateTimeFormat(locale, {
            timeZone,
            weekday: 'short',
            day: 'numeric',
        });
        const n = summary.buckets.length;
        const every = { today: 6, '7d': 1, '30d': 7, '90d': 21 }[summary.range];
        return summary.buckets.map((iso, index) => {
            const date = new Date(iso);
            const fromEnd = n - 1 - index;
            const name = summary.bucket === 'hour' ? hour.format(date) : day.format(date);
            const full = index === n - 1 ? t('chart.soFar', { label: name }) : name;
            let axis = '';
            if (summary.bucket === 'hour') {
                if (index % every === 0) axis = hour.format(date);
            } else if (fromEnd % every === 0) {
                axis = summary.range === '7d' ? weekDay.format(date) : short.format(date);
            }
            return { full, axis };
        });
    }, [summary.buckets, summary.bucket, summary.range, summary.timeZone, i18n.language, t]);
}

/**
 * The main chart: the period's spend, tokens or Claude runs per bucket as stacked smooth areas
 * (gradient fills, 2px top lines) split by model, kind or project, with its legend and totals,
 * dashed gridlines at four nice ticks and a few dates. Hover — or the arrow keys once it has
 * focus — shows a crosshair, a dot on each line and a tooltip with each series and the total;
 * "Table" shows the same numbers as a table. One y-axis; colours follow the entity.
 */
export function UsageChart({ summary }: UsageChartProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const { theme } = useTheme();
    const [metric, setMetric] = useState<UsageMetric>('spend');
    const [split, setSplit] = useState<UsageSplit>('model');
    const [asTable, setAsTable] = useState(false);
    const [hover, setHover] = useState(-1);
    const gradientBase = `usage-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const labels = useBucketLabels(summary);

    const series: UsageSeries[] = summary.splits[split];
    const n = summary.buckets.length;
    const values = series.map((s) =>
        Array.from({ length: n }, (_, i) => valueOf(s.points[i], metric)),
    );
    const totals = values.map((list) => list.reduce((sum, value) => sum + value, 0));
    const grand = totals.reduce((sum, value) => sum + value, 0);
    const columnTotals = Array.from({ length: n }, (_, i) =>
        values.reduce((sum, list) => sum + (list[i] ?? 0), 0),
    );
    const { step, top } = niceScale(Math.max(...columnTotals, 0));
    const bands = stackedBands(values, n, W, H, top);
    const names = series.map((s) => seriesLabel(t, split, s));
    const colors = series.map((s) => seriesColor(theme, s.slot));

    const metricWord = {
        spend: t('chart.metricSpend'),
        tokens: t('chart.metricTokens'),
        runs: t('chart.metricRunsLong'),
    }[metric];
    const title = t('chart.title', {
        metric: metricWord,
        per: summary.bucket === 'hour' ? t('chart.perHour') : t('chart.perDay'),
        range: t(`chart.range.${summary.range}`),
    });
    const splitWord = {
        model: t('chart.splitModel'),
        kind: t('chart.splitKind'),
        project: t('chart.splitProject'),
    }[split];
    const aria = t('chart.aria', {
        title,
        split: splitWord.toLowerCase(),
        total: metricValue(metric, grand, locale),
        series: names
            .map((name, j) => `${name} ${metricValue(metric, totals[j] ?? 0, locale)}`)
            .join(', '),
    });

    const xPercent = (i: number) => (n < 2 ? 50 : (i / (n - 1)) * 100);

    const onMove = (event: MouseEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const share = (event.clientX - box.left) / Math.max(1, box.width);
        const index = Math.round(share * (n - 1));
        setHover(Math.min(n - 1, Math.max(0, index)));
    };
    const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            const move = event.key === 'ArrowRight' ? 1 : -1;
            setHover((current) =>
                Math.min(n - 1, Math.max(0, current < 0 ? n - 1 : current + move)),
            );
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            setHover(event.key === 'Home' ? 0 : n - 1);
        } else if (event.key === 'Escape') {
            setHover(-1);
        }
    };

    const tip = hover >= 0 && hover < n ? hover : -1;
    const tipText =
        tip === -1
            ? ''
            : `${labels[tip]?.full ?? ''}: ${names
                  .map((name, j) => `${name} ${metricValue(metric, values[j]?.[tip] ?? 0, locale)}`)
                  .join(
                      ', ',
                  )}. ${t('chart.total')} ${metricValue(metric, columnTotals[tip] ?? 0, locale)}`;
    const showUnknownTokens =
        metric === 'tokens' && summary.unknownTokenRuns > 0 && summary.tokensSince !== null;

    return (
        <Panel
            heading={title}
            aside={
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                        legend={t('chart.metric')}
                        legendHidden
                        value={metric}
                        onValueChange={(value) => {
                            setHover(-1);
                            setMetric(value as UsageMetric);
                        }}
                        options={[
                            { value: 'spend', label: t('chart.metricSpend') },
                            { value: 'tokens', label: t('chart.metricTokens') },
                            { value: 'runs', label: t('chart.metricRuns') },
                        ]}
                    />
                    <div className="flex items-center gap-2">
                        <span aria-hidden="true" className="text-small text-muted-foreground">
                            {t('chart.split')}
                        </span>
                        <SegmentedControl
                            legend={t('chart.split')}
                            legendHidden
                            value={split}
                            onValueChange={(value) => {
                                setHover(-1);
                                setSplit(value as UsageSplit);
                            }}
                            options={[
                                { value: 'model', label: t('chart.splitModel') },
                                { value: 'kind', label: t('chart.splitKind') },
                                { value: 'project', label: t('chart.splitProject') },
                            ]}
                        />
                    </div>
                    <Button
                        type="button"
                        variant="outline"
                        aria-pressed={asTable}
                        onClick={() => {
                            setHover(-1);
                            setAsTable((shown) => !shown);
                        }}
                    >
                        {asTable ? (
                            <ChartLine aria-hidden="true" className="size-3.5" />
                        ) : (
                            <Table2 aria-hidden="true" className="size-3.5" />
                        )}
                        {asTable ? t('chart.chart') : t('chart.table')}
                    </Button>
                </div>
            }
        >
            <ul
                aria-label={t('chart.legend')}
                className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0"
            >
                {series.map((s, j) => (
                    <li key={s.key} className="flex items-center gap-2 text-body">
                        <span
                            aria-hidden="true"
                            className="size-2.5 flex-none rounded-[3px]"
                            style={{ background: colors[j] }}
                        />
                        <span>{names[j]}</span>
                        <span className="text-muted-foreground tabular-nums">
                            {metricValue(metric, totals[j] ?? 0, locale)}
                        </span>
                    </li>
                ))}
            </ul>
            {showUnknownTokens && summary.tokensSince !== null && (
                <p className="text-small text-muted-foreground">
                    {t('chart.tokensUnknown', {
                        date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
                            new Date(summary.tokensSince),
                        ),
                    })}
                </p>
            )}
            {series.length === 0 && (
                <p className="text-body text-muted-foreground">{t('chart.empty')}</p>
            )}
            {!asTable && series.length > 0 && (
                <div className="flex gap-2.5">
                    <div
                        aria-hidden="true"
                        className="relative w-11 text-caption font-normal text-faint"
                        style={{ height: H }}
                    >
                        {[0, 1, 2, 3].map((m) => (
                            <span
                                key={m}
                                className="absolute right-0 leading-[14px] tabular-nums"
                                style={{ bottom: `calc(${(m / 3) * 100}% - 7px)` }}
                            >
                                {axisValue(metric, step * m, locale)}
                            </span>
                        ))}
                    </div>
                    <div className="min-w-0 flex-1">
                        {/* The focusable wrapper reads each bucket with the arrow keys. */}
                        <div
                            role="group"
                            tabIndex={0}
                            aria-label={t('chart.keyboard', {
                                unit:
                                    summary.bucket === 'hour'
                                        ? t('chart.unitHour')
                                        : t('chart.unitDay'),
                            })}
                            onKeyDown={onKey}
                            onBlur={() => setHover(-1)}
                            className="rounded-ctl focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                        >
                            <div
                                role="img"
                                aria-label={aria}
                                onMouseMove={onMove}
                                onMouseLeave={() => setHover(-1)}
                                className="relative"
                                style={{ height: H }}
                            >
                                {[1, 2, 3].map((m) => (
                                    <span
                                        key={m}
                                        aria-hidden="true"
                                        className="absolute inset-x-0 border-t border-dashed border-line-2"
                                        style={{ bottom: `${(m / 3) * 100}%` }}
                                    />
                                ))}
                                <svg
                                    viewBox={`0 0 ${W} ${H}`}
                                    preserveAspectRatio="none"
                                    aria-hidden="true"
                                    className="absolute inset-0 size-full overflow-visible"
                                >
                                    <defs>
                                        {series.map((s, j) => (
                                            <linearGradient
                                                key={s.key}
                                                id={`${gradientBase}-${j}`}
                                                x1="0"
                                                y1="0"
                                                x2="0"
                                                y2="1"
                                            >
                                                <stop
                                                    offset="0"
                                                    stopColor={colors[j]}
                                                    stopOpacity={0.42}
                                                />
                                                <stop
                                                    offset="1"
                                                    stopColor={colors[j]}
                                                    stopOpacity={0.06}
                                                />
                                            </linearGradient>
                                        ))}
                                    </defs>
                                    {[...bands.keys()].reverse().map((j) => (
                                        <path
                                            key={`a${series[j]?.key}`}
                                            d={bands[j]?.area}
                                            fill={`url(#${gradientBase}-${j})`}
                                        />
                                    ))}
                                    {[...bands.keys()].reverse().map((j) => (
                                        <path
                                            key={`l${series[j]?.key}`}
                                            d={bands[j]?.line}
                                            fill="none"
                                            stroke={colors[j]}
                                            strokeWidth={2}
                                            strokeLinejoin="round"
                                            vectorEffect="non-scaling-stroke"
                                        />
                                    ))}
                                </svg>
                                <span
                                    aria-hidden="true"
                                    className="absolute inset-x-0 bottom-0 h-px bg-line-3"
                                />
                                {tip !== -1 && (
                                    <>
                                        <span
                                            aria-hidden="true"
                                            className="absolute inset-y-0 z-[1] w-px bg-foreground/25"
                                            style={{ left: `${xPercent(tip)}%` }}
                                        />
                                        {bands.map((band, j) => (
                                            <span
                                                key={series[j]?.key}
                                                aria-hidden="true"
                                                className="absolute z-[2] box-content size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow-[0_1px_3px_rgb(15_16_17/0.25)]"
                                                style={{
                                                    left: `${xPercent(tip)}%`,
                                                    top: band.tops[tip] ?? H,
                                                    background: colors[j],
                                                }}
                                            />
                                        ))}
                                        <div
                                            aria-hidden="true"
                                            className="pointer-events-none absolute top-1 z-[3] min-w-[200px] rounded-[10px] border border-line bg-raised/95 px-3 py-2.5 text-small shadow-popover backdrop-blur-sm"
                                            style={
                                                xPercent(tip) > 66
                                                    ? {
                                                          right: `calc(${100 - xPercent(tip)}% + 14px)`,
                                                      }
                                                    : { left: `calc(${xPercent(tip)}% + 14px)` }
                                            }
                                        >
                                            <div className="mb-1.5 font-semibold text-foreground">
                                                {labels[tip]?.full}
                                            </div>
                                            {[...series.keys()].reverse().map((j) => (
                                                <div
                                                    key={series[j]?.key}
                                                    className="flex items-center gap-2 leading-5"
                                                >
                                                    <span
                                                        className="size-2.5 flex-none rounded-[3px]"
                                                        style={{ background: colors[j] }}
                                                    />
                                                    <span className="flex-1 text-text-2">
                                                        {names[j]}
                                                    </span>
                                                    <span className="font-medium text-foreground tabular-nums">
                                                        {metricValue(
                                                            metric,
                                                            values[j]?.[tip] ?? 0,
                                                            locale,
                                                        )}
                                                    </span>
                                                </div>
                                            ))}
                                            <div className="mt-1.5 flex gap-2 border-t border-line pt-1.5 font-semibold text-foreground">
                                                <span className="flex-1">{t('chart.total')}</span>
                                                <span className="tabular-nums">
                                                    {metricValue(
                                                        metric,
                                                        columnTotals[tip] ?? 0,
                                                        locale,
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                        <p aria-live="polite" className="sr-only">
                            {tipText}
                        </p>
                        <div
                            aria-hidden="true"
                            className="relative mt-2 h-4 text-caption font-normal text-faint"
                        >
                            {labels.map(({ axis }, i) =>
                                axis === '' ? null : (
                                    <span
                                        key={summary.buckets[i]}
                                        className="absolute top-0 whitespace-nowrap tabular-nums"
                                        style={{
                                            left: `${xPercent(i)}%`,
                                            transform: `translateX(${i === 0 ? '0' : xPercent(i) > 96 ? '-100%' : '-50%'})`,
                                        }}
                                    >
                                        {axis}
                                    </span>
                                ),
                            )}
                        </div>
                    </div>
                </div>
            )}
            {asTable && series.length > 0 && (
                <div
                    role="region"
                    aria-label={t('chart.caption', { title })}
                    // Scrolls on its own: focusable so the keyboard can scroll it.
                    tabIndex={0}
                    className="max-h-80 overflow-auto rounded-box focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                >
                    <Table>
                        <TableCaption hidden>{t('chart.caption', { title })}</TableCaption>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t('chart.period')}</TableHead>
                                {names.map((name, j) => (
                                    <TableHead key={series[j]?.key} align="end">
                                        {name}
                                    </TableHead>
                                ))}
                                <TableHead align="end">{t('chart.total')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {[...labels.keys()].reverse().map((i) => (
                                <TableRow key={summary.buckets[i]}>
                                    <TableHead className="font-normal">{labels[i]?.full}</TableHead>
                                    {names.map((name, j) => (
                                        <TableCell
                                            key={series[j]?.key}
                                            align="end"
                                            label={name}
                                            className="tabular-nums"
                                        >
                                            {metricValue(metric, values[j]?.[i] ?? 0, locale)}
                                        </TableCell>
                                    ))}
                                    <TableCell
                                        align="end"
                                        label={t('chart.total')}
                                        className="font-medium tabular-nums"
                                    >
                                        {metricValue(metric, columnTotals[i] ?? 0, locale)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}
        </Panel>
    );
}
