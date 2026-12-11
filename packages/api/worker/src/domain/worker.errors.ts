import { DomainError } from '@landed/kernel';

/** A worker's name is empty or longer than `MAX_WORKER_NAME_LENGTH` after trimming. */
export class InvalidWorkerName extends DomainError {
    override readonly name = 'InvalidWorkerName';

    constructor() {
        super("A worker's name must have 1 to 60 characters.");
    }
}

/**
 * The worker is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class WorkerNotFound extends DomainError {
    override readonly name = 'WorkerNotFound';

    constructor() {
        super('The worker was not found.');
    }
}

/**
 * A worker presented no token, a malformed one, or one no worker has (unknown, replaced, or
 * its worker was deleted): one answer for every way a token is refused.
 */
export class InvalidWorkerToken extends DomainError {
    override readonly name = 'InvalidWorkerToken';

    constructor() {
        super('The worker token is invalid or was replaced.');
    }
}

/** Only an Owner, an Admin or the person who added a worker may change its settings. */
export class NotAllowedToEditWorker extends DomainError {
    override readonly name = 'NotAllowedToEditWorker';

    constructor() {
        super(
            'Only an Owner, an Admin or the person who added the worker may change its settings.',
        );
    }
}
