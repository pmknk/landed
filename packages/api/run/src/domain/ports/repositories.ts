/** A workspace repository, as the run context reads it. */
export interface RunRepository {
    readonly id: string;
    readonly key: string;
    readonly name: string;
    readonly mainBranch: string;
    readonly remoteUrl: string | null;
    /** Whether its own agents may use its `.mcp.json` servers. */
    readonly useMcpJson: boolean;
    /** Where it is cloned, by worker. */
    readonly locations: readonly { readonly workerId: string; readonly folder: string }[];
}

/** The workspace's repositories, which belong to the project context. */
export interface Repositories {
    /** The workspace's repositories, by key, for Landed's own work (no member asks). */
    list(workspaceId: string): Promise<readonly RunRepository[]>;
}
