import type { ListWorkspaceRepositories } from '@landed/project';
import type { Repositories, RunRepository } from '../../domain/ports/repositories';

/**
 * Run's `Repositories` port on project's public `ListWorkspaceRepositories`: the
 * anti-corruption layer that copies only a repository's key, name, branch, remote and folders.
 */
export class RepositoryDirectoryAcl implements Repositories {
    constructor(private readonly listRepositories: ListWorkspaceRepositories) {}

    async list(workspaceId: string): Promise<readonly RunRepository[]> {
        const repositories = await this.listRepositories.execute({ workspaceId });
        return repositories.map((repository) => ({
            id: repository.id,
            key: repository.key,
            name: repository.name,
            mainBranch: repository.mainBranch,
            remoteUrl: repository.remoteUrl,
            useMcpJson: repository.useMcpJson,
            locations: repository.locations.map((location) => ({ ...location })),
        }));
    }
}
