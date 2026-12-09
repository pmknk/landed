import type { Clock } from '../ports/clock';

/** The production `Clock`: the machine's time, as a new `Date` on every call. */
export class SystemClock implements Clock {
    now(): Date {
        return new Date();
    }
}
