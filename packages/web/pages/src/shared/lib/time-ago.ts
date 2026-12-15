import { relativeTimeFormat } from '@landed/design-system';

/** "3 min ago", "2 days ago" in the reader's language. */
export function timeAgo(iso: string, now: number, locale: string): string {
    const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
    const format = relativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
        ['second', 60],
        ['minute', 60],
        ['hour', 24],
        ['day', 30],
        ['month', 12],
    ];
    let value = seconds;
    for (const [unit, size] of steps) {
        if (Math.abs(value) < size) return format.format(value, unit);
        value = Math.round(value / size);
    }
    return format.format(value, 'year');
}
