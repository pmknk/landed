import { WorkerStatus, type WorkerSummary } from '@landed/contracts';

/** Whether the worker's heartbeats arrive: Landed can work through it now. */
export function isOnline(worker: Pick<WorkerSummary, 'status'>): boolean {
    return worker.status === WorkerStatus.enum.online;
}

/** Whether any of `workers` is online. */
export function anyOnline(workers: readonly Pick<WorkerSummary, 'status'>[]): boolean {
    return workers.some(isOnline);
}

/** A version as people read it: `v` and the number, never `vv` when the worker sent a `v`. */
export function shownVersion(version: string): string {
    return `v${version.replace(/^v/i, '')}`;
}

/**
 * Where the worker runs, as people read it: "host · os · v1.2.0" from its last hello; its name
 * until it has said hello.
 */
export function workerDetails(worker: Pick<WorkerSummary, 'name' | 'host'>): string {
    const { host } = worker;
    return host ? [host.hostname, host.os, shownVersion(host.version)].join(' · ') : worker.name;
}
