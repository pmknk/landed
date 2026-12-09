import type { Role } from '@landed/contracts';

/** One workspace a user belongs to, with the user's role in it. */
export interface MembershipOfUser {
    readonly workspace: { readonly id: string; readonly name: string };
    readonly role: Role;
}

/** The workspaces a user belongs to, as the current session shows them. */
export interface Memberships {
    /** The user's memberships, in workspace-name order; empty when there are none. */
    ofUser(userId: string): Promise<readonly MembershipOfUser[]>;
}
