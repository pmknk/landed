/**
 * Runs at most `max` tasks at once. Further tasks wait and start in the order they
 * arrived; a task frees its slot when it settles, whether it resolved, rejected or threw.
 */
export class ConcurrencyLimit {
    private running = 0;
    private readonly waiting: Array<() => void> = [];

    constructor(private readonly max: number) {}

    async run<T>(task: () => Promise<T>): Promise<T> {
        await this.acquire();
        try {
            return await task();
        } finally {
            this.release();
        }
    }

    private acquire(): Promise<void> {
        if (this.running < this.max) {
            this.running += 1;
            return Promise.resolve();
        }
        return new Promise((resolve) => this.waiting.push(resolve));
    }

    // Hands the slot straight to the next waiting task, so `running` stays the same.
    private release(): void {
        const next = this.waiting.shift();
        if (next === undefined) {
            this.running -= 1;
        } else {
            next();
        }
    }
}
