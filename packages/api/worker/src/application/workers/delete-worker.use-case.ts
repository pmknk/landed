import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { workerOfMember } from './member-access';

/** A member removes a worker from the workspace: its token stops working at once. */
export class DeleteWorker {
    constructor(private readonly deps: { workers: WorkerRepository; workspaces: Workspaces }) {}

    async execute(input: { userId: string; workspaceId: string; workerId: string }): Promise<void> {
        const worker = await workerOfMember(this.deps, input);
        await this.deps.workers.delete(worker);
    }
}
