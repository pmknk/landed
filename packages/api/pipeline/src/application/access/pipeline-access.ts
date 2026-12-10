import { Role } from '@landed/contracts';
import { NotAllowedToEditPipeline } from '../../domain/pipeline.errors';
import type { Projects } from '../../domain/ports/projects';
import type { Workspaces } from '../../domain/ports/workspaces';

/** The roles that may change a pipeline; every member may read it. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

interface ProjectInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
}

/**
 * Resolves when the user may read the project, as the project context answers it (its
 * `ProjectNotFound` otherwise).
 */
export async function assertReader(projects: Projects, input: ProjectInput): Promise<void> {
    await projects.assertVisible(input.userId, input.workspaceId, input.projectId);
}

/**
 * Resolves when the user may read the project and is the workspace's Owner or an Admin;
 * throws `NotAllowedToEditPipeline` for a Member.
 */
export async function assertEditor(
    deps: { projects: Projects; workspaces: Workspaces },
    input: ProjectInput,
): Promise<void> {
    await assertReader(deps.projects, input);
    const role = await deps.workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null || !EDITING_ROLES.includes(role)) throw new NotAllowedToEditPipeline();
}
