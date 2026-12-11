// Days and hours in the reader's time zone, without a date library: Intl tells the wall-clock
// parts of an instant in a zone, and a local midnight is found from its offset.

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The zone if Intl knows it, else UTC. */
export function timeZoneOf(tz: string | undefined): string {
    if (!tz) return 'UTC';
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return tz;
    } catch {
        return 'UTC';
    }
}

function formatterOf(timeZone: string): Intl.DateTimeFormat {
    let formatter = formatters.get(timeZone);
    if (formatter === undefined) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
            weekday: 'short',
        });
        formatters.set(timeZone, formatter);
    }
    return formatter;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** The wall-clock parts of an instant in a zone; `weekday` 0 is Monday. */
export interface LocalParts {
    readonly year: number;
    readonly month: number;
    readonly day: number;
    readonly hour: number;
    readonly minute: number;
    readonly second: number;
    readonly weekday: number;
}

export function localParts(at: Date, timeZone: string): LocalParts {
    const parts: Record<string, string> = {};
    for (const part of formatterOf(timeZone).formatToParts(at)) parts[part.type] = part.value;
    return {
        year: Number(parts['year']),
        month: Number(parts['month']),
        day: Number(parts['day']),
        hour: Number(parts['hour']) % 24,
        minute: Number(parts['minute']),
        second: Number(parts['second']),
        weekday: Math.max(0, WEEKDAYS.indexOf(parts['weekday'] ?? 'Mon')),
    };
}

/** How far the zone's wall clock is ahead of UTC at an instant, in milliseconds. */
function offsetAt(ms: number, timeZone: string): number {
    const p = localParts(new Date(ms), timeZone);
    const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return wall - (ms - (ms % 1000));
}

/** The instant of a wall-clock time in a zone (the day may be out of range: it rolls over). */
export function zonedTime(
    year: number,
    month: number,
    day: number,
    hour: number,
    timeZone: string,
): Date {
    const guess = Date.UTC(year, month - 1, day, hour);
    const first = guess - offsetAt(guess, timeZone);
    return new Date(guess - offsetAt(first, timeZone));
}

/**
 * The starts of a period's buckets, oldest first, the last one going on at `now`: today's hours
 * up to the current one, or the last `days` days (today included).
 */
export function bucketStarts(now: Date, days: number, hourly: boolean, timeZone: string): Date[] {
    const today = localParts(now, timeZone);
    if (hourly) {
        return Array.from({ length: today.hour + 1 }, (_, hour) =>
            zonedTime(today.year, today.month, today.day, hour, timeZone),
        );
    }
    return Array.from({ length: days }, (_, index) =>
        zonedTime(today.year, today.month, today.day - (days - 1 - index), 0, timeZone),
    );
}

/** The bucket an instant falls in (the last start not after it), or -1 before the first. */
export function bucketIndex(starts: readonly Date[], at: Date): number {
    const time = at.getTime();
    let low = 0;
    let high = starts.length - 1;
    let found = -1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        if ((starts[middle] as Date).getTime() <= time) {
            found = middle;
            low = middle + 1;
        } else {
            high = middle - 1;
        }
    }
    return found;
}

export { DAY_MS, HOUR_MS };
