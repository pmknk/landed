import type { GetWorkspace, ListMembershipsOfUser } from '@landed/workspace';
import type { Workspaces } from '../../domain/ports/workspaces';

/**
 * Worker's `Workspaces` port on workspace's public `ListMembershipsOfUser` and
 * `GetWorkspace`: the anti-corruption layer that copies only whether a user is a member and a
 * workspace's name, so nothing more of workspace's model leaks into worker.
 */
export class WorkspaceDirectoryAcl implements Workspaces {
    constructor(
        private readonly listMembershipsOfUser: ListMembershipsOfUser,
        private readonly getWorkspace: GetWorkspace,
    ) {}

    async isMember(userId: string, workspaceId: string): Promise<boolean> {
        const memberships = await this.listMembershipsOfUser.execute({ userId });
        return memberships.some(({ workspace }) => workspace.id === workspaceId);
    }

    async isOwnerOrAdmin(userId: string, workspaceId: string): Promise<boolean> {
        const memberships = await this.listMembershipsOfUser.execute({ userId });
        return memberships.some(
            ({ workspace, role }) =>
                workspace.id === workspaceId && (role === 'Owner' || role === 'Admin'),
        );
    }

    async nameOf(workspaceId: string): Promise<string | null> {
        const workspace = await this.getWorkspace.execute({ workspaceId });
        return workspace?.name ?? null;
    }
}
