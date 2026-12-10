import type { RepositoryUse } from '@landed/contracts';
import { DomainError } from '@landed/kernel';

/**
 * The project is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class ProjectNotFound extends DomainError {
    override readonly name = 'ProjectNotFound';

    constructor() {
        super('The project was not found.');
    }
}

/** Only an Owner or an Admin may create, edit or delete projects and repositories. */
export class NotAllowedToEditProjects extends DomainError {
    override readonly name = 'NotAllowedToEditProjects';

    constructor() {
        super('Only an Owner or an Admin may change projects.');
    }
}

/** Another project of the workspace already has this key. */
export class ProjectKeyTaken extends DomainError {
    override readonly name = 'ProjectKeyTaken';

    constructor() {
        super('Another project of the workspace has this key.');
    }
}

/** A repository's location names a worker the workspace does not have. */
export class UnknownWorker extends DomainError {
    override readonly name = 'UnknownWorker';

    constructor() {
        super('A location names a worker the workspace does not have.');
    }
}

/**
 * The project was saved by someone else since the version the person edited, so this save
 * would overwrite that change.
 */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('It was changed by someone else; load it again and retry.');
    }
}

/**
 * A delete of a repository, or a save that renames its key, while projects, pipeline blocks
 * or flow blocks still use it; `uses` says which.
 */
export class RepositoryInUse extends DomainError {
    override readonly name = 'RepositoryInUse';

    constructor(readonly uses: readonly RepositoryUse[]) {
        super('Projects or blocks still use this repository.');
    }
}

/**
 * The repository is unknown or belongs to another workspace, or the caller is not a member of
 * the workspace: one answer for all three.
 */
export class RepositoryNotFound extends DomainError {
    override readonly name = 'RepositoryNotFound';

    constructor() {
        super('The repository was not found.');
    }
}

/** Another repository of the workspace already has this key. */
export class RepositoryKeyTaken extends DomainError {
    override readonly name = 'RepositoryKeyTaken';

    constructor() {
        super('Another repository of the workspace has this key.');
    }
}

/** A project names a default repository the workspace does not have. */
export class UnknownRepository extends DomainError {
    override readonly name = 'UnknownRepository';

    constructor() {
        super('The project names a repository the workspace does not have.');
    }
}
