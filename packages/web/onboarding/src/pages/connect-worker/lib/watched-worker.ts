import type { IssuedWorkerToken, WorkerSummary } from '@landed/contracts';
import { isOnline } from '../../../entities/worker';
import { newestOnlineWorker, workerToReissue } from '../../../features/issue-worker-token';

/**
 * The worker the step waits for: the one whose token this page holds, as last read (or as
 * issued, before the list has it); without a token, a worker that is online already, else
 * the one a new token would be for.
 */
export function watchedWorker(
    workers: readonly WorkerSummary[] | undefined,
    issued: IssuedWorkerToken | null,
): WorkerSummary | undefined {
    if (issued) return workers?.find(({ id }) => id === issued.worker.id) ?? issued.worker;
    return workers && (newestOnlineWorker(workers) ?? workerToReissue(workers));
}

/** Whether the watched worker is online, so the step is done and the list need not be read. */
export function isConnected(
    workers: readonly WorkerSummary[] | undefined,
    issued: IssuedWorkerToken | null,
): boolean {
    const worker = watchedWorker(workers, issued);
    return worker !== undefined && isOnline(worker);
}
