import { Role, WorkspaceId } from '@landed/contracts';
import type { DomainError } from '@landed/kernel';
import { NotAllowedToAllowAllCommands, NotAllowedToEditLibrary } from '../../domain/library.errors';
import type { Workspaces } from '../../domain/ports/workspaces';

/** The roles that may create, edit or delete agents and skills; every member may read them. */
const EDITING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/**
 * Throws `notFound()` unless the user is a member of the workspace, so a person outside it
 * cannot tell whether it exists.
 */
export async function assertMember(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
    notFound: () => DomainError,
): Promise<void> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw notFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw notFound();
}

/**
 * Throws `notFound()` unless the user is a member of the workspace, and
 * `NotAllowedToEditLibrary` unless they are its Owner or an Admin.
 */
export async function assertEditor(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
    notFound: () => DomainError,
): Promise<void> {
    if (!WorkspaceId.safeParse(input.workspaceId).success) throw notFound();
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null) throw notFound();
    if (!EDITING_ROLES.includes(role)) throw new NotAllowedToEditLibrary();
}

/**
 * The roles that may let an agent run every command (its "All commands" access): it can then
 * do anything the worker's user can on the worker's machine.
 */
const ALL_COMMANDS_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

/**
 * Throws `NotAllowedToAllowAllCommands` unless the user may turn an agent's "All commands" on:
 * an Owner or an Admin. Checked on its own, so it holds even if editing agents opens up.
 */
export async function assertMayAllowAllCommands(
    workspaces: Workspaces,
    input: { userId: string; workspaceId: string },
): Promise<void> {
    const role = await workspaces.roleOf(input.userId, input.workspaceId);
    if (role === null || !ALL_COMMANDS_ROLES.includes(role)) {
        throw new NotAllowedToAllowAllCommands();
    }
}
