import type { GlobalSkill, IndexedItem, RepoSkill, TicketLibrary } from '@landed/contracts';

/**
 * The agents, instruction files and skills that live outside Landed, as the workers' last scans
 * listed them: repositories' main branches and machines' `~/.claude` (opted-in workers only).
 */
export interface LibraryPlaces {
    readonly items: readonly IndexedItem[];
    readonly repoSkills: readonly RepoSkill[];
    readonly globalSkills: readonly GlobalSkill[];
}

/** What the run context reads of the library: its agents, skills and blocks. */
export interface Library {
    /** Everything the workspace's library holds, as its member `userId` sees it. */
    contentsOf(userId: string, workspaceId: string): Promise<TicketLibrary>;

    /** What lives in repositories and on machines (Ask AI reads and reuses it). */
    placesOf?(userId: string, workspaceId: string): Promise<LibraryPlaces>;
}
