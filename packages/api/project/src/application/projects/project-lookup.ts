import { ProjectId } from '@landed/contracts';
import { ProjectNotFound, UnknownRepository } from '../../domain/project.errors';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryStore } from '../../domain/ports/repository.store';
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

/** Throws `UnknownRepository` when an id is not one of the workspace's repositories. */
export async function assertRepositoriesOfWorkspace(
    repositories: RepositoryStore,
    input: { workspaceId: string; repositoryIds: readonly string[] },
): Promise<void> {
    if (input.repositoryIds.length === 0) return;
    const ids = new Set(
        (await repositories.listByWorkspace(input.workspaceId)).map(({ id }) => id),
    );
    if (input.repositoryIds.some((id) => !ids.has(id))) throw new UnknownRepository();
}
