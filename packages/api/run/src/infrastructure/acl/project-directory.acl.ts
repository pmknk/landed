import type { Project } from '@landed/contracts';
import type { GetProject, ListProjects, ListRepositories } from '@landed/project';
import type { Projects, RunProject } from '../../domain/ports/projects';

/**
 * Run's `Projects` port on project's public `GetProject` and `ListRepositories`: the
 * anti-corruption layer that copies only what a ticket needs of its project, its default
 * repositories by key. A project the caller may not see is refused with project's own
 * `ProjectNotFound`.
 */
export class ProjectDirectoryAcl implements Projects {
    constructor(
        private readonly getProject: GetProject,
        private readonly listRepositories: ListRepositories,
        private readonly listProjects: ListProjects,
    ) {}

    async get(userId: string, workspaceId: string, projectId: string): Promise<RunProject> {
        const project = await this.getProject.execute({ userId, workspaceId, projectId });
        const keys =
            project.repositoryIds.length === 0
                ? new Map<string, string>()
                : await this.repositoryKeys(userId, workspaceId);
        return this.runProjectOf(project, keys);
    }

    async list(userId: string, workspaceId: string): Promise<readonly RunProject[]> {
        const { projects } = await this.listProjects.execute({ userId, workspaceId });
        const keys = await this.repositoryKeys(userId, workspaceId);
        return projects.map((project) => this.runProjectOf(project, keys));
    }

    private async repositoryKeys(userId: string, workspaceId: string) {
        const { repositories } = await this.listRepositories.execute({ userId, workspaceId });
        return new Map(repositories.map(({ id, key }) => [id, key]));
    }

    private runProjectOf(project: Project, keys: ReadonlyMap<string, string>): RunProject {
        return {
            id: project.id,
            name: project.name,
            key: project.key,
            description: project.description,
            defaultRepos: project.repositoryIds.flatMap((id) => {
                const key = keys.get(id);
                return key === undefined ? [] : [key];
            }),
            ticketTypes: project.ticketTypes.map(({ name }) => name),
            maxSpendPerTicketUsd: project.maxSpendPerTicketUsd,
            agentMemories: project.agentMemories,
        };
    }
}
