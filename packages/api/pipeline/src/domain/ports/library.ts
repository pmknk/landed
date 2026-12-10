import type { PipelineCatalog } from '@landed/contracts';

/** What the pipeline context reads about the library: its agents and blocks. */
export interface Library {
    /** The workspace's agents' ids and its blocks, as its member `userId` sees them. */
    catalogOf(userId: string, workspaceId: string): Promise<PipelineCatalog>;
}
