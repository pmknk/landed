import type { GetWorkerStatus, ListWorkers } from '@landed/worker';
import { WorkerNotFound } from '@landed/worker';
import type { Workers } from '../../domain/ports/workers';

/**
 * Run's `Workers` port on worker's public `ListWorkers` and `GetWorkerStatus`: whether a worker
 * of the workspace is online now. For a member, a worker of another workspace is refused with
 * worker's own `WorkerNotFound`.
 */
export class WorkerStatusAcl implements Workers {
    constructor(
        private readonly listWorkers: ListWorkers,
        private readonly getWorkerStatus: GetWorkerStatus,
    ) {}

    async isOnlineNow(workspaceId: string, workerId: string): Promise<boolean> {
        return (await this.getWorkerStatus.execute({ workspaceId, workerId })) === 'online';
    }

    async isOnline(userId: string, workspaceId: string, workerId: string): Promise<boolean> {
        const { workers } = await this.listWorkers.execute({ userId, workspaceId });
        const worker = workers.find(({ id }) => id === workerId);
        if (worker === undefined) throw new WorkerNotFound();
        return worker.status === 'online';
    }
}
