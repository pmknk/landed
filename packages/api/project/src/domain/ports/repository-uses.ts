/** One block of a pipeline or a flow that names a repository, by key. */
export interface NodeRepositoryUse {
    readonly kind: 'pipeline' | 'flow';
    readonly repositoryKey: string;
    /** The pipeline's project, or the flow. */
    readonly ownerId: string;
    readonly ownerName: string;
    readonly nodeId: string;
    readonly nodeTitle: string;
}

/**
 * Which blocks of the workspace's pipelines and flows name its repositories: the pipelines
 * belong to the pipeline context and the flows to the library, so the project context asks
 * through this port.
 */
export interface RepositoryUses {
    /** Every block of a saved pipeline or flow of the workspace that names a repository. */
    of(userId: string, workspaceId: string): Promise<readonly NodeRepositoryUse[]>;
}
