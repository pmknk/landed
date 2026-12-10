import type { Clock } from '@landed/kernel';
import type { WorkerStatus } from '@landed/contracts';
import type { WorkerRepository } from '../../domain/ports/worker.repository';

/**
 * A worker's status now, for Landed's own background work (no member asks): the wait
 * scheduler pauses a CI wait's polls while its worker is offline. Null for a worker the
 * workspace does not have.
 */
export class GetWorkerStatus {
    constructor(private readonly deps: { workers: WorkerRepository; clock: Clock }) {}

    async execute(input: { workspaceId: string; workerId: string }): Promise<WorkerStatus | null> {
        const worker = await this.deps.workers.get(input.workspaceId, input.workerId);
        return worker?.statusAt(this.deps.clock.now()) ?? null;
    }
}
