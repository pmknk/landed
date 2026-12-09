import { DomainError } from '@landed/kernel';

/** A workspace's name is empty or longer than `MAX_WORKSPACE_NAME_LENGTH` after trimming. */
export class InvalidWorkspaceName extends DomainError {
    override readonly name = 'InvalidWorkspaceName';

    constructor() {
        super("A workspace's name must have 1 to 100 characters.");
    }
}

/** A role is not one of Owner, Admin or Member. */
export class InvalidRole extends DomainError {
    override readonly name = 'InvalidRole';

    constructor() {
        super('The role is not one of Owner, Admin or Member.');
    }
}

/** A user id is not a UUID, the only form a user id takes (`UserId` in `@landed/contracts`). */
export class InvalidUserId extends DomainError {
    override readonly name = 'InvalidUserId';

    constructor() {
        super('The user id is not a UUID.');
    }
}

/** The user is already a member of the workspace; memberships are unique per user. */
export class AlreadyAMember extends DomainError {
    override readonly name = 'AlreadyAMember';

    constructor() {
        super('The user is already a member of the workspace.');
    }
}

/** The workspace changed since it was loaded, so this save would overwrite that change. */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('The workspace was changed by someone else; load it again and retry.');
    }
}

/** A workspace must always have at least one Owner; this one has none. */
export class WorkspaceWithoutOwner extends DomainError {
    override readonly name = 'WorkspaceWithoutOwner';

    constructor() {
        super('A workspace must have an Owner.');
    }
}

/** The user already belongs to a workspace, so cannot create one this way. */
export class AlreadyInAWorkspace extends DomainError {
    override readonly name = 'AlreadyInAWorkspace';

    constructor() {
        super('The user already belongs to a workspace.');
    }
}

/**
 * The workspace does not exist, or the caller is not its member: one answer for both, so a
 * refusal does not tell that a workspace exists.
 */
export class WorkspaceNotFound extends DomainError {
    override readonly name = 'WorkspaceNotFound';

    constructor() {
        super('The workspace was not found.');
    }
}

/** Only an Owner or an Admin may rename a workspace; this member is neither. */
export class NotAllowedToRenameWorkspace extends DomainError {
    override readonly name = 'NotAllowedToRenameWorkspace';

    constructor() {
        super('Only an Owner or an Admin may rename the workspace.');
    }
}
