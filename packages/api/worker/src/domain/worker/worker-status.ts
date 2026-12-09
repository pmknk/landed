import { WORKER_OFFLINE_AFTER_SECONDS, WorkerStatus } from '@landed/contracts';

const OFFLINE_AFTER_MS = WORKER_OFFLINE_AFTER_SECONDS * 1000;

/**
 * A worker's status at `now`, read from when it was last seen: `waiting` until its first
 * hello, `online` while the last hello or heartbeat is at most `WORKER_OFFLINE_AFTER_SECONDS`
 * old, `offline` after that.
 */
export function workerStatusAt(lastSeenAt: Date | null, now: Date): WorkerStatus {
    if (lastSeenAt === null) return WorkerStatus.enum.waiting;
    return now.getTime() - lastSeenAt.getTime() <= OFFLINE_AFTER_MS
        ? WorkerStatus.enum.online
        : WorkerStatus.enum.offline;
}
