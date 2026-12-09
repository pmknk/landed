import type { WorkspaceMembership } from '@landed/contracts';

/** Reads a user's memberships in the shape the current session returns them. */
export interface MembershipReadModel {
    /**
     * The user's memberships, ordered by workspace name, then by id. Names compare with A-Z
     * ignoring letter case and every other character by its Unicode code point, so the order
     * is the same in every database and locale: `Zeta` before `Ångström`, `Émile` before
     * `éclair`. Rejects with `InvalidUserId` when the user id is not a UUID.
     */
    listByUser(userId: string): Promise<WorkspaceMembership[]>;
}
