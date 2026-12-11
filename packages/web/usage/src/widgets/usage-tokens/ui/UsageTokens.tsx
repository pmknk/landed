import type { UsageSummary } from '@landed/contracts';
import { useTheme } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { seriesColor } from '../../../shared/config/palette';
import { compact, percent } from '../../../shared/lib/format';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { Panel } from '../../../shared/ui/Panel';

export interface UsageTokensProps {
    readonly summary: UsageSummary;
}

/** The donut's ring: radius and the length of its circle. */
const R = 70;
const C = 2 * Math.PI * R;

/**
 * "Where the tokens go": the period's tokens as a donut — cache read, input, cache write and
 * output, each with its value and share — with the total in its centre; a note on what cache
 * reads mean. Tokens from before they were recorded are left out, never counted as zero.
 */
export function UsageTokens({ summary }: UsageTokensProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const locale = i18n.language;
    const { theme } = useTheme();
    const tokens = summary.tokens;
    const parts = tokens
        ? [
              { key: 'cacheRead', value: tokens.cacheReadTokens },
              { key: 'input', value: tokens.inputTokens },
              { key: 'cacheWrite', value: tokens.cacheWriteTokens },
              { key: 'output', value: tokens.outputTokens },
          ]
        : [];
    const total = parts.reduce((sum, part) => sum + part.value, 0);
    let offset = 0;
    const arcs = parts.map((part, slot) => {
        const share = total === 0 ? 0 : part.value / total;
        const length = share === 0 ? 0 : Math.max(1, share * C - 3);
        const arc = {
            ...part,
            slot,
            share,
            dash: `${length.toFixed(2)} ${(C - length).toFixed(2)}`,
            offset: (-offset).toFixed(2),
        };
        offset += share * C;
        return arc;
    });
    const range = t(`chart.range.${summary.range}`);
    return (
        <Panel heading={t('tokens.heading')}>
            {tokens === null || total === 0 ? (
                <p className="text-body text-muted-foreground">{t('tokens.none')}</p>
            ) : (
                <div className="flex flex-wrap items-center gap-7">
                    <div
                        role="img"
                        aria-label={t('tokens.aria', {
                            range,
                            parts: arcs
                                .map(
                                    (arc) =>
                                        `${t(`tokens.${arc.key}`)} ${compact(arc.value, locale)} (${percent(arc.share, locale)})`,
                                )
                                .join(', '),
                        })}
                        className="relative size-44 flex-none"
                    >
                        <svg
                            viewBox="0 0 176 176"
                            aria-hidden="true"
                            className="block size-44 -rotate-90"
                        >
                            <circle
                                cx="88"
                                cy="88"
                                r={R}
                                fill="none"
                                stroke="var(--muted-bg)"
                                strokeWidth={18}
                            />
                            {arcs.map((arc) => (
                                <circle
                                    key={arc.key}
                                    cx="88"
                                    cy="88"
                                    r={R}
                                    fill="none"
                                    stroke={seriesColor(theme, arc.slot)}
                                    strokeWidth={18}
                                    strokeDasharray={arc.dash}
                                    strokeDashoffset={arc.offset}
                                />
                            ))}
                        </svg>
                        <div
                            aria-hidden="true"
                            className="absolute inset-0 flex flex-col items-center justify-center leading-tight"
                        >
                            <span className="text-[1.625rem] font-semibold tracking-[-0.02em] tabular-nums">
                                {compact(total, locale)}
                            </span>
                            <span className="mt-1 text-small text-muted-foreground">
                                {t('tokens.total')}
                            </span>
                        </div>
                    </div>
                    <ul className="m-0 flex min-w-[14rem] flex-1 list-none flex-col gap-3 p-0">
                        {arcs.map((arc) => (
                            <li key={arc.key} className="flex items-start gap-2.5">
                                <span
                                    aria-hidden="true"
                                    className="mt-[5px] size-2.5 flex-none rounded-[3px]"
                                    style={{ background: seriesColor(theme, arc.slot) }}
                                />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="flex items-baseline gap-2">
                                        <span className="flex-1 text-body font-medium">
                                            {t(`tokens.${arc.key}`)}
                                        </span>
                                        <span className="text-body font-semibold tabular-nums">
                                            {compact(arc.value, locale)}
                                        </span>
                                        <span className="w-9 text-end text-small text-muted-foreground tabular-nums">
                                            {percent(arc.share, locale)}
                                        </span>
                                    </span>
                                    <span className="text-small text-muted-foreground">
                                        {t(`tokens.${arc.key}Note`)}
                                    </span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            <p className="border-t border-line pt-3 text-small text-muted-foreground">
                {t('tokens.footnote')}
            </p>
        </Panel>
    );
}
