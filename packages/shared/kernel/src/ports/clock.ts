/** Tells the time. Domain code reads the time only through this port, so tests can fix it. */
export interface Clock {
    now(): Date;
}
