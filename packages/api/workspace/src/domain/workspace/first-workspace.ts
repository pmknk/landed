import { AlreadyInAWorkspace } from '../workspace.errors';

/**
 * A user may create a workspace this way only while they belong to none, whatever their role
 * elsewhere: throws `AlreadyInAWorkspace` otherwise.
 */
export function assertBelongsToNoWorkspace(memberships: readonly unknown[]): void {
    if (memberships.length > 0) throw new AlreadyInAWorkspace();
}
