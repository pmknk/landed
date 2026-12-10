import { ProjectId } from '@landed/contracts';
import { ProjectNotFound, UnknownWorker } from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { Workers } from '../../domain/ports/workers';
import type { Project } from '../../domain/project/project.aggregate';

/** The workspace's project with this id; throws `ProjectNotFound` when it has none. */
export async function projectOf(
    projects: ProjectRepository,
    input: { workspaceId: string; projectId: string },
): Promise<Project> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!ProjectId.safeParse(input.projectId).success) throw new ProjectNotFound();
    const project = await projects.get(input.workspaceId, input.projectId);
    if (project === null) throw new ProjectNotFound();
    return project;
}

/**
 * The ids of the workspace's workers; throws `UnknownWorker` when `workerId` is not one of
 * them.
 */
export async function assertWorkerOfWorkspace(
    workers: Workers,
    input: { userId: string; workspaceId: string; workerId: string },
): Promise<ReadonlySet<string>> {
    const ids = await workers.idsOf(input.userId, input.workspaceId);
    if (!ids.has(input.workerId)) throw new UnknownWorker();
    return ids;
}
