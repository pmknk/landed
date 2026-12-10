import { Role, WorkspaceId } from '@landed/contracts';
import { NotAllowedToEditProjects, RepositoryNotFound } from '../../domain/project.errors';
import type { Workspaces } from '../../domain/ports/workspaces';

/** The roles that may create, edit or delete repositories; every member may read them. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/** Throws `RepositoryNotFound` unless the user is a member of the workspace. */
export async function assertRepositoryReader(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
): Promise<void> {
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw new RepositoryNotFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw new RepositoryNotFound();
}

/**
 * Throws `RepositoryNotFound` unless the user is a member of the workspace, and
 * `NotAllowedToEditProjects` unless they are its Owner or an Admin.
 */
export async function assertRepositoryEditor(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
): Promise<void> {
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw new RepositoryNotFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw new RepositoryNotFound();
    if (!EDITING_ROLES.includes(role)) throw new NotAllowedToEditProjects();
}
