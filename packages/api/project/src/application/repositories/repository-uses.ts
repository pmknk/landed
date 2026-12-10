import type { RepositoryUse } from '@landed/contracts';
import type { ProjectRepository } from '../../domain/ports/project.repository';
import type { RepositoryStore } from '../../domain/ports/repository.store';
import type { RepositoryUses } from '../../domain/ports/repository-uses';
import type { Repository } from '../../domain/repository/repository.aggregate';

/** What reading the uses of the workspace's repositories needs. */
export interface UsesDeps {
    readonly projects: ProjectRepository;
    readonly repositories: RepositoryStore;
    readonly repositoryUses: RepositoryUses;
}

/**
 * Every use of the workspace's repositories, by key: the projects that start their tickets
 * with one (by id), then the pipeline and flow blocks that name one (by key).
 */
export async function usesByKey(
    deps: UsesDeps,
    input: { userId: string; workspaceId: string },
    repositories: readonly Repository[],
): Promise<Map<string, RepositoryUse[]>> {
    const [projects, nodes] = await Promise.all([
        deps.projects.listByWorkspace(input.workspaceId),
        deps.repositoryUses.of(input.userId, input.workspaceId),
    ]);
    const keyById = new Map(repositories.map((repository) => [repository.id, repository.key]));
    const projectNames = new Map(projects.map((project) => [project.id, project.settings.name]));
    const uses = new Map<string, RepositoryUse[]>();
    const add = (key: string, use: RepositoryUse) => uses.set(key, [...(uses.get(key) ?? []), use]);
    for (const project of projects) {
        for (const id of project.settings.repositoryIds) {
            const key = keyById.get(id);
            if (key === undefined) continue;
            add(key, {
                kind: 'project',
                repositoryKey: key,
                ownerId: project.id,
                ownerName: project.settings.name,
                nodeId: null,
                nodeTitle: null,
            });
        }
    }
    for (const node of nodes) {
        // A deleted project's pipeline no longer counts.
        if (node.kind === 'pipeline' && !projectNames.has(node.ownerId)) continue;
        add(node.repositoryKey, {
            kind: node.kind,
            repositoryKey: node.repositoryKey,
            ownerId: node.ownerId,
            ownerName:
                node.kind === 'pipeline'
                    ? (projectNames.get(node.ownerId) ?? node.ownerName)
                    : node.ownerName,
            nodeId: node.nodeId,
            nodeTitle: node.nodeTitle,
        });
    }
    return uses;
}
