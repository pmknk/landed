// An agent's max time: the clock of the time it works, which stops while it waits for a
// person's answer. When the clock reaches the limit its signal aborts, and the job stops the
// `claude` process group (SIGTERM, then SIGKILL).

/** One minute of max time, in milliseconds. */
const MINUTE_MS = 60_000;

export class MaxTimeClock {
    private readonly controller = new AbortController();
    private limitMs: number | null;
    /** The time worked before the clock last started, in milliseconds. */
    private workedMs = 0;
    /** When the clock last started; null while it is stopped. */
    private since: number | null = null;
    private timer: NodeJS.Timeout | undefined;
    /** How many waits for a person are under way: the clock runs only when there are none. */
    private waits = 0;
    private started = false;

    /** A clock of `maxMinutes`; null for no limit, which never aborts. */
    constructor(private minutes: number | null) {
        this.limitMs = minutes === null ? null : minutes * MINUTE_MS;
    }

    get maxMinutes(): number | null {
        return this.minutes;
    }

    /**
     * Goes by another limit from now on (the agent was updated while it waited), counting the
     * time already worked.
     */
    setLimit(maxMinutes: number | null): void {
        const running = this.since !== null;
        this.halt();
        this.minutes = maxMinutes;
        this.limitMs = maxMinutes === null ? null : maxMinutes * MINUTE_MS;
        if (running) this.run();
    }

    /** Aborted once the time worked reaches the limit. */
    get signal(): AbortSignal {
        return this.controller.signal;
    }

    get expired(): boolean {
        return this.controller.signal.aborted;
    }

    /** "Stopped after N minutes (Max time)". */
    get message(): string {
        const minutes = this.maxMinutes ?? 0;
        return `Stopped after ${minutes} minute${minutes === 1 ? '' : 's'} (Max time)`;
    }

    /** Starts the clock with the job's work. */
    start(): void {
        this.started = true;
        this.run();
    }

    /** Stops the clock while the agent waits for a person's answer. */
    pause(): void {
        this.waits += 1;
        this.halt();
    }

    /** Starts the clock again once the person answered (or the wait ended). */
    resume(): void {
        this.waits = Math.max(0, this.waits - 1);
        this.run();
    }

    /** Stops the clock for good, at the job's end. */
    stop(): void {
        this.started = false;
        this.halt();
    }

    private run(): void {
        if (!this.started || this.waits > 0 || this.since !== null || this.expired) return;
        if (this.limitMs === null) return;
        this.since = Date.now();
        this.timer = setTimeout(
            () => {
                this.halt();
                this.controller.abort();
            },
            Math.max(0, this.limitMs - this.workedMs),
        );
    }

    private halt(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
        if (this.since !== null) this.workedMs += Date.now() - this.since;
        this.since = null;
    }
}
