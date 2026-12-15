import { numberFormat, relativeTimeFormat } from '@landed/design-system';

/** The units a relative time is said in, largest first, with their length in seconds. */
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
    ['day', 24 * 60 * 60],
    ['hour', 60 * 60],
    ['minute', 60],
];

/** `iso` relative to `now` in `locale`, in the largest unit that fits: "now", "3 minutes ago". */
export function relativeTime(iso: string, now: number, locale: string): string {
    const format = relativeTimeFormat(locale, { numeric: 'auto' });
    const seconds = Math.round((Date.parse(iso) - now) / 1000);
    if (Math.abs(seconds) < 45) return format.format(0, 'second');
    for (const [unit, length] of UNITS) {
        if (Math.abs(seconds) >= length) return format.format(Math.round(seconds / length), unit);
    }
    return format.format(Math.round(seconds / 60), 'minute');
}

/** How long from `from` to `to` (or `now`), short: "45 s", "3 min", "2 h 5 min". */
export function durationBetween(from: string, to: string | null, now: number, locale: string) {
    const ms = Math.max(0, (to === null ? now : Date.parse(to)) - Date.parse(from));
    const unit = (value: number, name: 'second' | 'minute' | 'hour') =>
        numberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'narrow' }).format(value);
    const seconds = Math.round(ms / 1000);
    if (seconds < 60) return unit(seconds, 'second');
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return unit(minutes, 'minute');
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? unit(hours, 'hour') : `${unit(hours, 'hour')} ${unit(rest, 'minute')}`;
}

/** US dollars, to the cent: "$0.42". */
export const usd = (value: number, locale: string): string =>
    numberFormat(locale, { style: 'currency', currency: 'USD' }).format(value);
