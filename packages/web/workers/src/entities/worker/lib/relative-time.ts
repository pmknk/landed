import { relativeTimeFormat } from '@landed/design-system';

/** The units a relative time is said in, largest first, with their length in seconds. */
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
    ['year', 365 * 24 * 60 * 60],
    ['month', 30 * 24 * 60 * 60],
    ['week', 7 * 24 * 60 * 60],
    ['day', 24 * 60 * 60],
    ['hour', 60 * 60],
    ['minute', 60],
];

/** Under this many seconds a time is "now". */
const NOW_SECONDS = 45;

/**
 * `iso` relative to `now`, in `locale`, in the largest unit that fits: "now", "2 minutes ago",
 * "yesterday". A time a little ahead of `now` (clocks apart) is "now" too.
 */
export function relativeTime(iso: string, now: number, locale: string): string {
    const format = relativeTimeFormat(locale, { numeric: 'auto' });
    const seconds = Math.round((Date.parse(iso) - now) / 1000);
    if (Math.abs(seconds) < NOW_SECONDS) return format.format(0, 'second');
    for (const [unit, length] of UNITS) {
        if (Math.abs(seconds) >= length) return format.format(Math.round(seconds / length), unit);
    }
    return format.format(Math.round(seconds / 60), 'minute');
}
