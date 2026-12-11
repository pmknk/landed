import type { UsageMetric } from '@landed/contracts';

// Numbers as the Usage page writes them: money to the cent (whole dollars from $100), tokens
// and counts compact (39.3M, 44k), in the reader's language.

export function money(value: number, locale: string): string {
    const whole = Math.abs(value) >= 100;
    return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: whole ? 0 : 2,
        maximumFractionDigits: whole ? 0 : 2,
    }).format(value);
}

export function compact(value: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: value >= 1e6 && value < 1e7 ? 2 : 1,
    }).format(value);
}

export function count(value: number, locale: string): string {
    return new Intl.NumberFormat(locale).format(value);
}

/** A share 0–1 as a whole percent. */
export function percent(share: number, locale: string): string {
    return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(
        share,
    );
}

/** A value of a metric: money for spend, compact for tokens and runs. */
export function metricValue(metric: UsageMetric, value: number, locale: string): string {
    return metric === 'spend' ? money(value, locale) : compact(value, locale);
}

/** An axis tick: whole dollars from $10, one decimal under. */
export function axisValue(metric: UsageMetric, value: number, locale: string): string {
    if (metric !== 'spend') return compact(value, locale);
    const whole = value === 0 || value >= 10;
    return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: whole ? 0 : value < 1 ? 2 : 1,
        maximumFractionDigits: whole ? 0 : value < 1 ? 2 : 1,
    }).format(value);
}

/** A model family as people say it: `opus` → Opus; a model without one as named. */
export function modelLabel(model: string | null): string | null {
    if (model === null || model === '' || model === 'unknown') return null;
    const family = ['opus', 'sonnet', 'haiku'].find((name) => model.toLowerCase().includes(name));
    if (family === undefined) return model;
    return family.charAt(0).toUpperCase() + family.slice(1);
}

/** Minutes and seconds since `iso`: "4 min 22 s". */
export function elapsed(iso: string, now: number): { minutes: number; seconds: number } {
    const total = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
    return { minutes: Math.floor(total / 60), seconds: total % 60 };
}
