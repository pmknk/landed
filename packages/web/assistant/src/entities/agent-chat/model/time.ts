import { dateTimeFormat, relativeTimeFormat } from '@landed/design-system';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** When a chat was last used, as the list shows it: "now", "2 min ago", "yesterday", "Dec 9". */
export function chatTimeAgo(iso: string, locale: string, now = Date.now()): string {
    const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
    const relative = relativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
    if (seconds < MINUTE) return relative.format(0, 'second');
    if (seconds < HOUR) return relative.format(-Math.floor(seconds / MINUTE), 'minute');
    if (seconds < DAY) return relative.format(-Math.floor(seconds / HOUR), 'hour');
    if (seconds < 2 * DAY) return relative.format(-1, 'day');
    return dateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(new Date(iso));
}

/** A time of day: "14:02". */
export function clockTime(iso: string, locale: string): string {
    return dateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}
