/** What the run context reads of a project, which belongs to the project context. */
export interface RunProject {
    readonly id: string;
    readonly name: string;
    readonly key: string;
    readonly description: string;
    /** Its default repositories, by key, the primary one first; none for work without code. */
    readonly defaultRepos: readonly string[];
    /** The kinds of ticket it has, by name. */
    readonly ticketTypes: readonly string[];
    /** "Max spend per ticket" in US dollars, which its tickets start with; null for none. */
    readonly maxSpendPerTicketUsd: number | null;
    /** "Agent memories": drafts for approval, or saved directly. */
    readonly agentMemories?: 'needApproval' | 'saveDirectly';
}

/** The projects, as the project context answers for them. */
export interface Projects {
    /**
     * The workspace's project, as its member `userId` sees it; throws the project context's
     * `ProjectNotFound` otherwise.
     */
    get(userId: string, workspaceId: string, projectId: string): Promise<RunProject>;

    /** The workspace's projects, by name, as its member `userId` sees them. */
    list(userId: string, workspaceId: string): Promise<readonly RunProject[]>;
}
