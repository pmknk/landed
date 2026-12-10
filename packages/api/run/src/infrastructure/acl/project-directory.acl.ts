import type { GetProject } from '@landed/project';
import type { Projects, RunProject } from '../../domain/ports/projects';

/**
 * Run's `Projects` port on project's public `GetProject`: the anti-corruption layer that copies
 * only what a ticket needs of its project. A project the caller may not see is refused with
 * project's own `ProjectNotFound`.
 */
export class ProjectDirectoryAcl implements Projects {
    constructor(private readonly getProject: GetProject) {}

    async get(userId: string, workspaceId: string, projectId: string): Promise<RunProject> {
        const project = await this.getProject.execute({ userId, workspaceId, projectId });
        return {
            id: project.id,
            name: project.name,
            key: project.key,
            workerId: project.workerId,
            repositories: project.repositories.map((repository) => ({ ...repository })),
            ticketTypes: project.ticketTypes.map(({ name }) => name),
        };
    }
}
