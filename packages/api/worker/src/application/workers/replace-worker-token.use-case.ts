import type { Clock } from '@landed/kernel';
import type { IssuedWorkerToken } from '@landed/contracts';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { WorkerTokens } from '../../domain/ports/worker-tokens';
import type { Workspaces } from '../../domain/ports/workspaces';
import { workerOfMember } from './member-access';
import { summaryOf } from './worker-summary';

/**
 * A member gives a worker a new token, e.g. when the old one was lost: the old token stops
 * working at once, and the new one is in the answer once.
 */
export class ReplaceWorkerToken {
    constructor(
        private readonly deps: {
            workers: WorkerRepository;
            workspaces: Workspaces;
            tokens: WorkerTokens;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        workerId: string;
    }): Promise<IssuedWorkerToken> {
        const worker = await workerOfMember(this.deps, input);
        const token = worker.replaceToken(this.deps.tokens);
        await this.deps.workers.saveToken(worker);
        return { worker: summaryOf(worker, this.deps.clock.now()), token };
    }
}
