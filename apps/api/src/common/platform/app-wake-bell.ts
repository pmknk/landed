import { Injectable, type BeforeApplicationShutdown } from '@nestjs/common';

/**
 * Wakes waiters in this process when something they wait for may have happened: a worker's
 * long poll for a job (`jobs:<workspaceId>`) or for its MCP requests (`mcp`). A ring is only a
 * hint — the waiter reads again — so a missed or extra ring costs a read, never correctness.
 */
export interface WakeBell {
    ring(key: string): void;
    /** Whether the bell closed (the process is shutting down): waits end at once. */
    readonly closed: boolean;
    /**
     * Resolves after a ring of `key`, after `ms`, or when `signal` aborts or the bell closes,
     * whichever comes first: true when it was rung.
     */
    wait(key: string, ms: number, signal?: AbortSignal): Promise<boolean>;
}

/** The `WakeBell` of one process: waiters by key, each woken once. `close()` wakes them all. */
export class InProcessWakeBell implements WakeBell {
    private readonly waiters = new Map<string, Set<(rung: boolean) => void>>();
    private isClosed = false;

    get closed(): boolean {
        return this.isClosed;
    }

    ring(key: string): void {
        const waiting = this.waiters.get(key);
        if (waiting === undefined) return;
        this.waiters.delete(key);
        for (const wake of waiting) wake(true);
    }

    wait(key: string, ms: number, signal?: AbortSignal): Promise<boolean> {
        if (this.isClosed || ms <= 0 || signal?.aborted === true) return Promise.resolve(false);
        return new Promise((resolve) => {
            let set = this.waiters.get(key);
            if (set === undefined) {
                set = new Set();
                this.waiters.set(key, set);
            }
            const done = (rung: boolean) => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', onAbort);
                const current = this.waiters.get(key);
                current?.delete(done);
                if (current?.size === 0) this.waiters.delete(key);
                resolve(rung);
            };
            const onAbort = () => done(false);
            const timer = setTimeout(() => done(false), ms);
            signal?.addEventListener('abort', onAbort, { once: true });
            set.add(done);
        });
    }

    /** How many waiters wait now (for the memory soak's checks). */
    get waiting(): number {
        let count = 0;
        for (const set of this.waiters.values()) count += set.size;
        return count;
    }

    /** Wakes every waiter and refuses new waits: the process is shutting down. */
    close(): void {
        this.isClosed = true;
        for (const key of [...this.waiters.keys()]) {
            const waiting = this.waiters.get(key);
            this.waiters.delete(key);
            for (const wake of waiting ?? []) wake(false);
        }
    }
}

/**
 * The API's `WakeBell` (workers' long polls wait on it). When the app closes, every waiting
 * request is answered at once, so a held claim never keeps the API from stopping.
 */
@Injectable()
export class AppWakeBell extends InProcessWakeBell implements BeforeApplicationShutdown {
    beforeApplicationShutdown(): void {
        this.close();
    }
}
