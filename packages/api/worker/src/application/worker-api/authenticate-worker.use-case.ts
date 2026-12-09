import { WorkerToken } from '@landed/contracts';
import { InvalidWorkerToken } from '../../domain/worker.errors';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { WorkerTokens } from '../../domain/ports/worker-tokens';

/** The worker a token belongs to, as the worker routes know it. */
export interface AuthenticatedWorker {
    readonly workerId: string;
    readonly workspaceId: string;
}

/**
 * Finds the worker of the token a worker process presents, by the token's hash. No token, a
 * malformed one, or one no worker has (replaced, or its worker deleted) is refused with
 * `InvalidWorkerToken`; a malformed one without reading the database.
 */
export class AuthenticateWorker {
    constructor(private readonly deps: { workers: WorkerRepository; tokens: WorkerTokens }) {}

    async execute(input: { token: string | undefined }): Promise<AuthenticatedWorker> {
        if (input.token === undefined || !WorkerToken.safeParse(input.token).success) {
            throw new InvalidWorkerToken();
        }
        const worker = await this.deps.workers.findByTokenHash(this.deps.tokens.hash(input.token));
        if (worker === null) throw new InvalidWorkerToken();
        return { workerId: worker.id, workspaceId: worker.workspaceId };
    }
}
