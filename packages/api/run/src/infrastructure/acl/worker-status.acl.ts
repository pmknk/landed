import type { ListWorkers } from '@landed/worker';
import { WorkerNotFound } from '@landed/worker';
import type { Workers } from '../../domain/ports/workers';

/**
 * Run's `Workers` port on worker's public `ListWorkers`: whether a worker of the workspace is
 * online now. A worker of another workspace is refused with worker's own `WorkerNotFound`.
 */
export class WorkerStatusAcl implements Workers {
    constructor(private readonly listWorkers: ListWorkers) {}

    async isOnline(userId: string, workspaceId: string, workerId: string): Promise<boolean> {
        const { workers } = await this.listWorkers.execute({ userId, workspaceId });
        const worker = workers.find(({ id }) => id === workerId);
        if (worker === undefined) throw new WorkerNotFound();
        return worker.status === 'online';
    }
}
