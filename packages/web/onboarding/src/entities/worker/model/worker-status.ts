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
