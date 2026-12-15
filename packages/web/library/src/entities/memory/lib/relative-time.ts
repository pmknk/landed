import { dateTimeFormat, relativeTimeFormat } from '@landed/design-system';

/** The units a relative time is said in, largest first, with their length in seconds. */
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
    ['year', 365 * 24 * 60 * 60],
    ['month', 30 * 24 * 60 * 60],
    ['week', 7 * 24 * 60 * 60],
    ['day', 24 * 60 * 60],
    ['hour', 60 * 60],
    ['minute', 60],
];

/** `iso` relative to now, in `locale`, in the largest unit that fits: "2 days ago", "today". */
export function memoryTimeAgo(iso: string, locale: string, now = Date.now()): string {
    const format = relativeTimeFormat(locale, { numeric: 'auto' });
    const seconds = Math.round((Date.parse(iso) - now) / 1000);
    const days = seconds / (24 * 60 * 60);
    if (Math.abs(days) < 1) return format.format(0, 'day');
    for (const [unit, length] of UNITS) {
        if (Math.abs(seconds) >= length) return format.format(Math.round(seconds / length), unit);
    }
    return format.format(0, 'day');
}

/** A date as "Nov 28". */
export function memoryShortDate(iso: string, locale: string): string {
    return dateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(new Date(iso));
}

/** `WEB-142` → `142`, the ticket's number in its route. */
export function ticketNumberOf(key: string): string {
    return key.slice(key.lastIndexOf('-') + 1);
}
