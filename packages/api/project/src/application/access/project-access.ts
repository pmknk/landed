import { Role, WorkspaceId } from '@landed/contracts';
import { NotAllowedToEditProjects, ProjectNotFound } from '../../domain/project.errors';
import type { Workspaces } from '../../domain/ports/workspaces';

/** The roles that may create, edit or delete projects; every member may read them. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/**
 * Throws `ProjectNotFound` unless the user is a member of the workspace, so a person outside
 * it cannot tell whether it exists.
 */
export async function assertMember(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
): Promise<void> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw new ProjectNotFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw new ProjectNotFound();
}

/**
 * Throws `ProjectNotFound` unless the user is a member of the workspace, and
 * `NotAllowedToEditProjects` unless they are its Owner or an Admin.
 */
export async function assertEditor(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
): Promise<void> {
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw new ProjectNotFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw new ProjectNotFound();
    if (!EDITING_ROLES.includes(role)) throw new NotAllowedToEditProjects();
}
