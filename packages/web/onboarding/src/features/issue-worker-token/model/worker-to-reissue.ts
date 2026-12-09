import { WorkerStatus, type WorkerSummary } from '@landed/contracts';

/** Newest first, by when each was created. */
const newestFirst = (a: WorkerSummary, b: WorkerSummary) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt);

/**
 * The worker a new token is for when this page holds none: the newest that is still waiting
 * for its first hello (most likely the one the person was setting up), else the newest
 * offline one. Never an online worker: replacing its token would stop it. Nothing when every
 * worker is online or there is none, so a new worker is made instead.
 */
export function workerToReissue(workers: readonly WorkerSummary[]): WorkerSummary | undefined {
    const sorted = [...workers].sort(newestFirst);
    return (
        sorted.find((worker) => worker.status === WorkerStatus.enum.waiting) ??
        sorted.find((worker) => worker.status === WorkerStatus.enum.offline)
    );
}

/** The newest online worker, if any. */
export function newestOnlineWorker(workers: readonly WorkerSummary[]): WorkerSummary | undefined {
    return [...workers]
        .sort(newestFirst)
        .find((worker) => worker.status === WorkerStatus.enum.online);
}
