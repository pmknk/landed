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

/** Only an Owner or an Admin may create, edit or delete projects. */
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

/** The project names a worker the workspace does not have. */
export class UnknownWorker extends DomainError {
    override readonly name = 'UnknownWorker';

    constructor() {
        super('The project names a worker the workspace does not have.');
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
 * A save that removes (or renames) repositories that blocks of the project's pipeline still
 * name; `uses` says which blocks.
 */
export class RepositoryInUse extends DomainError {
    override readonly name = 'RepositoryInUse';

    constructor(readonly uses: readonly RepositoryUse[]) {
        super('Blocks of the pipeline use a repository this save removes.');
    }
}
