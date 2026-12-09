import type { ListMembershipsOfUser } from '@landed/workspace';
import type { MembershipOfUser, Memberships } from '../../domain/ports/memberships';

/**
 * Identity's `Memberships` port on workspace's public `ListMembershipsOfUser`: the
 * anti-corruption layer that copies only what identity asks for, each workspace's id and name
 * and the role, so nothing more of workspace's model leaks into identity.
 */
export class WorkspaceMembershipsAcl implements Memberships {
    constructor(private readonly listMembershipsOfUser: ListMembershipsOfUser) {}

    async ofUser(userId: string): Promise<readonly MembershipOfUser[]> {
        const listed = await this.listMembershipsOfUser.execute({ userId });
        return listed.map(({ workspace, role }) => ({
            workspace: { id: workspace.id, name: workspace.name },
            role,
        }));
    }
}
