import type { TicketLibrary } from '@landed/contracts';
import type {
    GetLibraryIndex,
    GetSkillIndex,
    ListAgents,
    ListBlocks,
    ListInstructions,
    ListMcpServers,
    ListSkills,
} from '@landed/library';
import type { ListWorkspaceRepositories } from '@landed/project';
import type { Library, LibraryPlaces } from '../../domain/ports/library';

/**
 * Run's `Library` port on library's public `ListAgents`, `ListSkills`, `ListBlocks` and
 * `ListInstructions` (and
 * the repositories' keys, for Repo skills): a ticket copies the items its pipeline uses when
 * it starts. Blocks carry the names of the
 * worker secrets they read, never a value.
 */
export class LibrarySourceAcl implements Library {
    constructor(
        private readonly listAgents: ListAgents,
        private readonly listSkills: ListSkills,
        private readonly listBlocks: ListBlocks,
        private readonly listRepositories: ListWorkspaceRepositories,
        private readonly listInstructions?: ListInstructions,
        private readonly listMcpServers?: ListMcpServers,
        private readonly libraryIndex?: GetLibraryIndex,
        private readonly skillIndex?: GetSkillIndex,
    ) {}

    async placesOf(userId: string, workspaceId: string): Promise<LibraryPlaces> {
        const [index, skills] = await Promise.all([
            this.libraryIndex?.execute({ userId, workspaceId }) ?? { items: [], changes: [] },
            this.skillIndex?.execute({ userId, workspaceId }) ?? { repo: [], global: [] },
        ]);
        return { items: index.items, repoSkills: skills.repo, globalSkills: skills.global };
    }

    async contentsOf(userId: string, workspaceId: string): Promise<TicketLibrary> {
        const [
            { agents },
            { skills },
            { blocks },
            repositories,
            { instructions },
            { servers, workerServers },
        ] = await Promise.all([
            this.listAgents.execute({ userId, workspaceId }),
            this.listSkills.execute({ userId, workspaceId }),
            this.listBlocks.execute({ userId, workspaceId }),
            this.listRepositories.execute({ workspaceId }),
            this.listInstructions?.execute({ userId, workspaceId }) ?? { instructions: [] },
            this.listMcpServers?.execute({ userId, workspaceId }) ?? {
                servers: [],
                workerServers: [],
            },
        ]);
        const repoKeys = Object.fromEntries(repositories.map(({ id, key }) => [id, key]));
        return {
            agents,
            skills,
            blocks,
            instructions,
            mcpServers: servers,
            workerMcpServers: workerServers,
            repoKeys,
        };
    }
}
