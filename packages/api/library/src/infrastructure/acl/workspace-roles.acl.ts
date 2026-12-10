import type { Role } from '@landed/contracts';
import type { ListMembershipsOfUser } from '@landed/workspace';
import type { Workspaces } from '../../domain/ports/workspaces';

/**
 * Library's `Workspaces` port on workspace's public `ListMembershipsOfUser`: the
 * anti-corruption layer that copies only the user's role in a workspace, so nothing more of
 * workspace's model leaks into library.
 */
export class WorkspaceRolesAcl implements Workspaces {
    constructor(private readonly listMembershipsOfUser: ListMembershipsOfUser) {}

    async roleOf(userId: string, workspaceId: string): Promise<Role | null> {
        const memberships = await this.listMembershipsOfUser.execute({ userId });
        return memberships.find(({ workspace }) => workspace.id === workspaceId)?.role ?? null;
    }
}
