import type { Clock, IdGenerator } from '@landed/kernel';
import type { IssuedWorkerToken } from '@landed/contracts';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { WorkerTokens } from '../../domain/ports/worker-tokens';
import type { Workspaces } from '../../domain/ports/workspaces';
import { Worker } from '../../domain/worker/worker.aggregate';
import { assertMember } from './member-access';
import { summaryOf } from './worker-summary';

/**
 * A member of a workspace adds a worker to it. The worker's token is in the answer once and
 * is stored only as its hash.
 */
export class CreateWorker {
    constructor(
        private readonly deps: {
            workers: WorkerRepository;
            workspaces: Workspaces;
            tokens: WorkerTokens;
            ids: IdGenerator;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        name: string;
    }): Promise<IssuedWorkerToken> {
        await assertMember(this.deps.workspaces, input.userId, input.workspaceId);
        const { worker, token } = Worker.register({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            name: input.name,
            createdBy: input.userId,
            tokens: this.deps.tokens,
            clock: this.deps.clock,
        });
        await this.deps.workers.add(worker);
        return { worker: summaryOf(worker, this.deps.clock.now()), token };
    }
}
