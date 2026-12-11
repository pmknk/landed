import type { GetProject, ListRepositories } from '@landed/project';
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
    ) {}

    async get(userId: string, workspaceId: string, projectId: string): Promise<RunProject> {
        const project = await this.getProject.execute({ userId, workspaceId, projectId });
        const keys =
            project.repositoryIds.length === 0
                ? new Map<string, string>()
                : new Map(
                      (
                          await this.listRepositories.execute({ userId, workspaceId })
                      ).repositories.map(({ id, key }) => [id, key]),
                  );
        return {
            id: project.id,
            name: project.name,
            key: project.key,
            defaultRepos: project.repositoryIds.flatMap((id) => {
                const key = keys.get(id);
                return key === undefined ? [] : [key];
            }),
            ticketTypes: project.ticketTypes.map(({ name }) => name),
            maxSpendPerTicketUsd: project.maxSpendPerTicketUsd,
        };
    }
}
