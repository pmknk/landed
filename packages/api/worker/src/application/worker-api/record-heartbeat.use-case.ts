import type { Clock } from '@landed/kernel';
import { InvalidWorkerToken } from '../../domain/worker.errors';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { AuthenticatedWorker } from './authenticate-worker.use-case';

/**
 * A worker process is still connected: it is seen now. A worker deleted since it was
 * authenticated is refused with `InvalidWorkerToken`.
 */
export class RecordHeartbeat {
    constructor(private readonly deps: { workers: WorkerRepository; clock: Clock }) {}

    async execute(input: { worker: AuthenticatedWorker }): Promise<void> {
        const worker = await this.deps.workers.get(input.worker.workspaceId, input.worker.workerId);
        if (worker === null) throw new InvalidWorkerToken();
        worker.heartbeat(this.deps.clock);
        await this.deps.workers.recordSeen(worker);
    }
}
