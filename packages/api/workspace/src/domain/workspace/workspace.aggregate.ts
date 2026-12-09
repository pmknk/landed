import type { Clock } from '@landed/kernel';
import { MAX_WORKSPACE_NAME_LENGTH, Role, UserId } from '@landed/contracts';
import {
    AlreadyAMember,
    InvalidRole,
    InvalidUserId,
    InvalidWorkspaceName,
    NotAllowedToRenameWorkspace,
    WorkspaceWithoutOwner,
} from '../workspace.errors';
import { WorkspaceCreated, WorkspaceRenamed, type WorkspaceEvent } from '../workspace.events';

/** One user's place in a workspace. The user is known only by id. */
export interface Membership {
    readonly userId: string;
    readonly role: Role;
}

/** The trimmed name; throws `InvalidWorkspaceName` unless it has 1 to 100 characters. */
function checkedName(typed: string): string {
    const name = typed.trim();
    if (name.length === 0 || name.length > MAX_WORKSPACE_NAME_LENGTH) {
        throw new InvalidWorkspaceName();
    }
    return name;
}

/**
 * Throws `InvalidUserId` unless the id is a UUID (`UserId` in `@landed/contracts`), the form
 * the `memberships.user_id` column stores. Every way in that takes a user id checks it here.
 */
export function assertUserId(userId: string): void {
    if (!UserId.safeParse(userId).success) {
        throw new InvalidUserId();
    }
}

/** The roles that may rename a workspace. */
const RENAMING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

function copyOf({ userId, role }: Membership): Membership {
    return { userId, role };
}

/**
 * A group people work in. Each user is a member at most once, with exactly one role, and
 * there is always at least one Owner: whoever creates it.
 */
export class Workspace {
    private _memberships: Membership[];
    private _name: string;
    private events: WorkspaceEvent[] = [];

    private constructor(
        readonly id: string,
        name: string,
        /**
         * The stored version this workspace was loaded at; 0 when never saved. A save does
         * not change it: load the workspace again to save it again.
         */
        readonly version: number,
        memberships: readonly Membership[],
    ) {
        this._name = name;
        this._memberships = memberships.map(copyOf);
    }

    get name(): string {
        return this._name;
    }

    /**
     * A new workspace whose only member is its creator, as Owner; records `WorkspaceCreated`
     * at the clock's time. Throws `InvalidWorkspaceName` unless the trimmed name has 1 to 100
     * characters, then `InvalidUserId` unless the creator's id is a UUID.
     */
    static create(props: { id: string; name: string; createdBy: string; clock: Clock }): Workspace {
        const name = checkedName(props.name);
        assertUserId(props.createdBy);
        const workspace = new Workspace(props.id, name, 0, [
            { userId: props.createdBy, role: Role.enum.Owner },
        ]);
        workspace.events.push(new WorkspaceCreated(props.id, props.createdBy, props.clock.now()));
        return workspace;
    }

    /** A workspace as it was stored; for repositories only, so no rule is checked. */
    static restore(props: {
        id: string;
        name: string;
        version: number;
        memberships: readonly Membership[];
    }): Workspace {
        return new Workspace(props.id, props.name, props.version, props.memberships);
    }

    /**
     * Throws `WorkspaceWithoutOwner` unless a member is an Owner. Every repository checks it
     * before writing, so a workspace restored without one cannot be stored again.
     */
    assertHasOwner(): void {
        if (!this._memberships.some(({ role }) => role === Role.enum.Owner)) {
            throw new WorkspaceWithoutOwner();
        }
    }

    /** The events recorded since the last call, oldest first; each is handed out once. */
    pullEvents(): WorkspaceEvent[] {
        const events = this.events;
        this.events = [];
        return events;
    }

    /** Copies of the memberships, in the order they were added. */
    get memberships(): readonly Membership[] {
        return this._memberships.map(copyOf);
    }

    /**
     * Adds the user with this role. Throws `InvalidUserId` for a user id that is not a UUID,
     * `InvalidRole` for a role outside the shared `Role` enum, then `AlreadyAMember` when
     * the user is a member already.
     */
    addMember(userId: string, role: Role): void {
        assertUserId(userId);
        if (!Role.safeParse(role).success) {
            throw new InvalidRole();
        }
        if (this._memberships.some((membership) => membership.userId === userId)) {
            throw new AlreadyAMember();
        }
        this._memberships.push({ userId, role });
    }

    /**
     * Gives the workspace a new name, as `by` asks; records `WorkspaceRenamed` at the clock's
     * time, unless the trimmed name is the one it has. Throws `NotAllowedToRenameWorkspace`
     * unless `by` is an Owner or an Admin of it, then `InvalidWorkspaceName` unless the trimmed
     * name has 1 to 100 characters.
     */
    rename(props: { name: string; by: string; clock: Clock }): void {
        const role = this.roleOf(props.by);
        if (role === undefined || !RENAMING_ROLES.includes(role)) {
            throw new NotAllowedToRenameWorkspace();
        }
        const name = checkedName(props.name);
        if (name === this._name) return;
        this._name = name;
        this.events.push(new WorkspaceRenamed(this.id, name, props.by, props.clock.now()));
    }

    /** The member's role, or undefined when the user is not a member. */
    roleOf(userId: string): Role | undefined {
        return this._memberships.find((membership) => membership.userId === userId)?.role;
    }
}
