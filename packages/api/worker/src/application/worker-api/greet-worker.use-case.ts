import type { Clock } from '@landed/kernel';
import {
    WORKER_HEARTBEAT_SECONDS,
    type WorkerHello,
    type WorkerHelloAnswer,
} from '@landed/contracts';
import { InvalidWorkerToken } from '../../domain/worker.errors';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import type { AuthenticatedWorker } from './authenticate-worker.use-case';

/**
 * A worker process says hello: it is seen now and its host is kept. The answer tells it who
 * it is, for its log, and how often to send a heartbeat. A worker deleted since it was
 * authenticated is refused with `InvalidWorkerToken`.
 */
export class GreetWorker {
    constructor(
        private readonly deps: { workers: WorkerRepository; workspaces: Workspaces; clock: Clock },
    ) {}

    async execute(input: {
        worker: AuthenticatedWorker;
        hello: WorkerHello;
    }): Promise<WorkerHelloAnswer> {
        const worker = await this.deps.workers.get(input.worker.workspaceId, input.worker.workerId);
        if (worker === null) throw new InvalidWorkerToken();
        worker.hello(input.hello.host, input.hello, this.deps.clock);
        await this.deps.workers.recordSeen(worker);
        const workspaceName = (await this.deps.workspaces.nameOf(worker.workspaceId)) ?? '';
        return {
            workerId: worker.id,
            workerName: worker.name,
            workspaceName,
            heartbeatSeconds: WORKER_HEARTBEAT_SECONDS,
        };
    }
}
