import type { WorkspaceMembership } from '@landed/contracts';
import type { MembershipReadModel } from '../../domain/ports/membership.read-model';

/** Lists the workspaces a user belongs to, each with the user's role. */
export class ListMembershipsOfUser {
    constructor(private readonly deps: { memberships: MembershipReadModel }) {}

    execute(input: { userId: string }): Promise<WorkspaceMembership[]> {
        return this.deps.memberships.listByUser(input.userId);
    }
}
