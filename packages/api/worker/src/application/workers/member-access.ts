import { WorkerId } from '@landed/contracts';
import { WorkerNotFound } from '../../domain/worker.errors';
import type { WorkerRepository } from '../../domain/ports/worker.repository';
import type { Workspaces } from '../../domain/ports/workspaces';
import type { Worker } from '../../domain/worker/worker.aggregate';

/**
 * Throws `WorkerNotFound` unless the user is a member of the workspace, so a person outside
 * it cannot tell whether it exists. Any member may manage its workers.
 */
export async function assertMember(
    workspaces: Workspaces,
    userId: string,
    workspaceId: string,
): Promise<void> {
    if (!(await workspaces.isMember(userId, workspaceId))) throw new WorkerNotFound();
}

/**
 * The workspace's worker with this id, for a member of the workspace; throws `WorkerNotFound`
 * when the user is not a member, the id is not a worker id, or the workspace has no such
 * worker.
 */
export async function workerOfMember(
    deps: { workspaces: Workspaces; workers: WorkerRepository },
    input: { userId: string; workspaceId: string; workerId: string },
): Promise<Worker> {
    await assertMember(deps.workspaces, input.userId, input.workspaceId);
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!WorkerId.safeParse(input.workerId).success) throw new WorkerNotFound();
    const worker = await deps.workers.get(input.workspaceId, input.workerId);
    if (worker === null) throw new WorkerNotFound();
    return worker;
}
