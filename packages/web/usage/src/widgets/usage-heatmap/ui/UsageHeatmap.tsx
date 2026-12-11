import type { UsageSummary } from '@landed/contracts';
import { useTheme } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { HEAT_RAMP } from '../../../shared/config/palette';
import { money } from '../../../shared/lib/format';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { Panel } from '../../../shared/ui/Panel';

export interface UsageHeatmapProps {
    readonly summary: UsageSummary;
}

const hourOf = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/**
 * "When Claude works": the period's spend by weekday (Monday first) and hour, in the reader's
 * time zone, on one sequential blue ramp with a Less → More key. A cell's title says its spend;
 * the whole reads as one image with the busiest hour named.
 */
export function UsageHeatmap({ summary }: UsageHeatmapProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const { theme } = useTheme();
    const ramp = HEAT_RAMP[theme];
    const days = t('heatmap.days', { returnObjects: true }) as string[];
    const max = Math.max(...summary.heatmap.flat(), 0);
    let peak = { day: 0, hour: 0, value: 0 };
    summary.heatmap.forEach((row, day) =>
        row.forEach((value, hour) => {
            if (value > peak.value) peak = { day, hour, value };
        }),
    );
    const bin = (value: number) =>
        max === 0 || value / max < 0.04 ? 0 : Math.min(6, 1 + Math.floor((value / max) * 6));
    const range = t(`chart.range.${summary.range}`);
    return (
        <Panel
            heading={t('heatmap.heading')}
            aside={
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-small text-muted-foreground">
                        {t('heatmap.subtitle', { range })}
                    </span>
                    <span
                        aria-hidden="true"
                        className="flex items-center gap-1 text-caption font-normal text-muted-foreground"
                    >
                        {t('heatmap.less')}
                        {ramp.slice(1).map((color) => (
                            <span
                                key={color}
                                className="size-3 rounded-[3px]"
                                style={{ background: color }}
                            />
                        ))}
                        {t('heatmap.more')}
                    </span>
                </div>
            }
        >
            <div
                role="img"
                aria-label={
                    max === 0
                        ? t('heatmap.ariaEmpty', { range })
                        : t('heatmap.aria', { range, day: days[peak.day], hour: hourOf(peak.hour) })
                }
                className="flex gap-2"
            >
                <div
                    aria-hidden="true"
                    className="grid w-8 grid-rows-[repeat(7,18px)] gap-y-1 text-caption font-normal text-muted-foreground"
                >
                    {days.map((day) => (
                        <span key={day}>{day}</span>
                    ))}
                </div>
                <div className="min-w-0 flex-1">
                    <div
                        aria-hidden="true"
                        className="grid auto-rows-[18px] grid-cols-[repeat(24,minmax(0,1fr))] gap-1"
                    >
                        {summary.heatmap.flatMap((row, day) =>
                            row.map((value, hour) => (
                                <span
                                    key={`${day}-${hour}`}
                                    title={t('heatmap.cell', {
                                        day: days[day],
                                        hour: hourOf(hour),
                                        value: money(value, locale),
                                    })}
                                    className="rounded-[4px]"
                                    style={{ background: ramp[bin(value)] }}
                                />
                            )),
                        )}
                    </div>
                    <div
                        aria-hidden="true"
                        className="mt-1.5 grid grid-cols-4 text-caption font-normal text-faint"
                    >
                        {[0, 6, 12, 18].map((hour) => (
                            <span key={hour}>{hourOf(hour)}</span>
                        ))}
                    </div>
                </div>
            </div>
        </Panel>
    );
}
