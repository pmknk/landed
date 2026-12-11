import type { Clock, EventBus } from '@landed/kernel';
import {
    WORKER_HEARTBEAT_SECONDS,
    type WorkerHello,
    type WorkerHelloAnswer,
} from '@landed/contracts';
import { InvalidWorkerToken } from '../../domain/worker.errors';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import { WorkerGreeted } from '../../domain/worker/worker-events';
import type { AuthenticatedWorker } from './authenticate-worker.use-case';

/**
 * A worker process says hello: it is seen now and its host is kept. The answer tells it who
 * it is, for its log, and how often to send a heartbeat. A worker deleted since it was
 * authenticated is refused with `InvalidWorkerToken`. `WorkerGreeted` is published after the
 * save (the skill index reads the worker's repositories and machine again).
 */
export class GreetWorker {
    constructor(
        private readonly deps: {
            workers: WorkerRepository;
            workspaces: Workspaces;
            clock: Clock;
            events?: EventBus;
        },
    ) {}

    async execute(input: {
        worker: AuthenticatedWorker;
        hello: WorkerHello;
    }): Promise<WorkerHelloAnswer> {
        const worker = await this.deps.workers.get(input.worker.workspaceId, input.worker.workerId);
        if (worker === null) throw new InvalidWorkerToken();
        worker.hello(input.hello.host, input.hello, this.deps.clock);
        await this.deps.workers.recordSeen(worker);
        await this.deps.events?.publishAll([
            new WorkerGreeted(worker.workspaceId, worker.id, this.deps.clock.now()),
        ]);
        const workspaceName = (await this.deps.workspaces.nameOf(worker.workspaceId)) ?? '';
        return {
            workerId: worker.id,
            workerName: worker.name,
            workspaceName,
            heartbeatSeconds: WORKER_HEARTBEAT_SECONDS,
        };
    }
}
