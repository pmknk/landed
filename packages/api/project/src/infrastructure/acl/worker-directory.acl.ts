import type { ListWorkers } from '@landed/worker';
import type { Workers } from '../../domain/ports/workers';

/**
 * Project's `Workers` port on worker's public `ListWorkers`: the anti-corruption layer that
 * copies only the ids of a workspace's workers, so nothing more of worker's model (never a
 * token) leaks into project.
 */
export class WorkerDirectoryAcl implements Workers {
    constructor(private readonly listWorkers: ListWorkers) {}

    async idsOf(userId: string, workspaceId: string): Promise<ReadonlySet<string>> {
        const { workers } = await this.listWorkers.execute({ userId, workspaceId });
        return new Set(workers.map(({ id }) => id));
    }
}
