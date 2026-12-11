import type { GetCurrentSession } from '@landed/identity';
import type { People } from '../../domain/ports/people';

/**
 * Run's `People` port on identity's public `GetCurrentSession`: the anti-corruption layer that
 * copies only a user's name and whether they belong to the workspace.
 */
export class PeopleDirectoryAcl implements People {
    constructor(private readonly getCurrentSession: GetCurrentSession) {}

    async memberName(userId: string, workspaceId: string): Promise<string | null> {
        const session = await this.getCurrentSession.execute({ userId });
        const member = session.memberships.some(({ workspace }) => workspace.id === workspaceId);
        if (!member) return null;
        return session.user.name.trim() || session.user.email;
    }

    async isOwnerOrAdmin(userId: string, workspaceId: string): Promise<boolean> {
        const session = await this.getCurrentSession.execute({ userId });
        const membership = session.memberships.find(
            ({ workspace }) => workspace.id === workspaceId,
        );
        return membership?.role === 'Owner' || membership?.role === 'Admin';
    }
}
