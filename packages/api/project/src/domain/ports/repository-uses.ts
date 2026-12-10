import type { RepositoryUse } from '@landed/contracts';

/**
 * Which blocks of a project's pipeline name its repositories; the pipeline belongs to the
 * pipeline context, so the project context asks through this port.
 */
export interface RepositoryUses {
    /** Every block of the project's saved pipeline that names a repository, by repository. */
    of(userId: string, workspaceId: string, projectId: string): Promise<readonly RepositoryUse[]>;
}
