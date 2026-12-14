/** A worker of the workspace, as a claim or a ticket's wait for one sees it. */
export interface RunWorker {
    readonly id: string;
    readonly name: string;
    readonly online: boolean;
    /** The names of its secrets, never their values. */
    readonly secretNames: readonly string[];
    /** Whether `gh` is signed in on it. */
    readonly githubCli: boolean;
    /** Whether its machine's own Claude Code skills are indexed (it opted in). */
    readonly showGlobalSkills: boolean;
    /** Who added it; null for a worker added before this was kept. */
    readonly createdBy: string | null;
    /** The MCP servers its machine's Claude Code has, by name (servers from workers). */
    readonly mcpServerNames?: readonly string[];
    /** The agent files of its machine (`~/.claude/agents`), by name, as its last scan listed them. */
    readonly machineAgentNames?: readonly string[];
}

/** The workspace's workers, as the worker context answers for them. */
export interface Workers {
    /**
     * Whether the workspace's worker is online now, as its member `userId` sees it; throws the
     * worker context's `WorkerNotFound` for a worker of another workspace.
     */
    isOnline(userId: string, workspaceId: string, workerId: string): Promise<boolean>;

    /**
     * The workspace's workers with whether each is online now, for Landed's own work (a claim,
     * the wait scheduler, a ticket's wait for a worker), oldest first.
     */
    list(workspaceId: string): Promise<readonly RunWorker[]>;
}
