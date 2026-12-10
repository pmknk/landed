import type { GetProject, ListProjects } from '@landed/project';
import type { Projects } from '../../domain/ports/projects';

/**
 * Pipeline's `Projects` port on project's public `GetProject` and `ListProjects`: the
 * anti-corruption layer that copies only whether a project is there, its repositories' keys
 * and the projects' ids.
 * A project the caller may not see is refused with project's own `ProjectNotFound`.
 */
export class ProjectDirectoryAcl implements Projects {
    constructor(
        private readonly getProject: GetProject,
        private readonly listProjects: ListProjects,
    ) {}

    async assertVisible(userId: string, workspaceId: string, projectId: string): Promise<void> {
        await this.getProject.execute({ userId, workspaceId, projectId });
    }

    async repositoryKeysOf(
        userId: string,
        workspaceId: string,
        projectId: string,
    ): Promise<ReadonlySet<string>> {
        const project = await this.getProject.execute({ userId, workspaceId, projectId });
        return new Set(project.repositories.map(({ key }) => key));
    }

    async idsOf(userId: string, workspaceId: string): Promise<ReadonlySet<string>> {
        const { projects } = await this.listProjects.execute({ userId, workspaceId });
        return new Set(projects.map(({ id }) => id));
    }
}
