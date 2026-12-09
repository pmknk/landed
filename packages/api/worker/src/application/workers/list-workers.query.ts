import type { Clock } from '@landed/kernel';
import type { WorkerList } from '@landed/contracts';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from './member-access';
import { summaryOf } from './worker-summary';

/** A workspace's workers, newest first, each with its status read from the clock now. */
export class ListWorkers {
    constructor(
        private readonly deps: { workers: WorkerRepository; workspaces: Workspaces; clock: Clock },
    ) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<WorkerList> {
        await assertMember(this.deps.workspaces, input.userId, input.workspaceId);
        const workers = await this.deps.workers.listByWorkspace(input.workspaceId);
        const now = this.deps.clock.now();
        return { workers: workers.map((worker) => summaryOf(worker, now)) };
    }
}
