import type { WorkerSummary } from '@landed/contracts';
import type { Worker } from '../../domain/worker/worker.aggregate';

/** The worker as the web app lists it, its status read at `now`; never its token. */
export function summaryOf(worker: Worker, now: Date): WorkerSummary {
    return {
        id: worker.id,
        name: worker.name,
        status: worker.statusAt(now),
        lastSeenAt: worker.lastSeenAt?.toISOString() ?? null,
        host: worker.host,
        createdAt: worker.createdAt.toISOString(),
    };
}
