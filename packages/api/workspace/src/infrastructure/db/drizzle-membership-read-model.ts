import type { WorkspaceMembership } from '@landed/contracts';
import { eq, sql } from 'drizzle-orm';
import type { WorkspaceDatabase } from './database';
import { assertUserId } from '../../domain/workspace/workspace.aggregate';
import type { MembershipReadModel } from '../../domain/ports/membership.read-model';
import { memberships, workspaces } from './schema';

/** Reads a user's memberships and roles from Postgres, one statement per read. */
export class DrizzleMembershipReadModel implements MembershipReadModel {
    constructor(private readonly db: WorkspaceDatabase) {}

    async listByUser(userId: string): Promise<WorkspaceMembership[]> {
        // Postgres would fail on a malformed id with its own error (22P02).
        assertUserId(userId);
        const rows = await this.db
            .select({ id: workspaces.id, name: workspaces.name, role: memberships.role })
            .from(memberships)
            .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
            .where(eq(memberships.userId, userId))
            // Under the "C" collation `lower` folds only A-Z and the order is by bytes, so
            // it does not depend on the database's locale (see the port).
            .orderBy(sql`lower(${workspaces.name} COLLATE "C")`, workspaces.id);
        return rows.map(({ id, name, role }) => ({ workspace: { id, name }, role }));
    }
}
