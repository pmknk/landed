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

/** Only the person who added a worker, an Owner or an Admin may open a terminal on it. */
export class NotAllowedToUseTerminal extends DomainError {
    override readonly name = 'NotAllowedToUseTerminal';

    constructor() {
        super('Only the person who added the worker, an Owner or an Admin may open a terminal.');
    }
}

/** The worker was not started with `--allow-terminal`. */
export class TerminalOff extends DomainError {
    override readonly name = 'TerminalOff';

    constructor() {
        super('Terminal is off on this machine. Start the worker with --allow-terminal.');
    }
}

/** The worker's terminal channel is not connected to the API (offline, or restarting). */
export class TerminalUnavailable extends DomainError {
    override readonly name = 'TerminalUnavailable';

    constructor() {
        super("The worker's terminal channel is not connected.");
    }
}

/** No such terminal session of this person on this worker, or it ended. */
export class TerminalSessionNotFound extends DomainError {
    override readonly name = 'TerminalSessionNotFound';

    constructor() {
        super('The terminal session was not found.');
    }
}

/** The worker could not open the terminal; `reason` says why in plain words. */
export class TerminalOpenFailed extends DomainError {
    override readonly name = 'TerminalOpenFailed';

    constructor(readonly reason: string) {
        super(`The terminal could not be opened: ${reason}`);
    }
}

/** The page is unknown, in another workspace, or not one the caller may see. */
export class PageNotFound extends DomainError {
    override readonly name = 'PageNotFound';

    constructor() {
        super('The page was not found.');
    }
}

/** Only an Owner, an Admin or the person who added a page may change where it shows. */
export class NotAllowedToEditPage extends DomainError {
    override readonly name = 'NotAllowedToEditPage';

    constructor(
        message = 'Only an Owner, an Admin or the person who added the page may change it.',
    ) {
        super(message);
    }
}

/** Only an Owner or an Admin approves or rejects a page. */
export class NotAllowedToReviewPage extends DomainError {
    override readonly name = 'NotAllowedToReviewPage';

    constructor() {
        super('Only an Owner or an Admin may approve or reject a page.');
    }
}

/**
 * A page source the worker did not report: only the folders its owner allowed with
 * `--pages-dir`, and the page folders found in them or in a repository, can be added.
 */
export class PageFolderNotAllowed extends DomainError {
    override readonly name = 'PageFolderNotAllowed';

    constructor() {
        super('That folder is not one the worker allows for pages.');
    }
}

/** A page's files weigh more than 2 MB, or are not text or images. */
export class PageTooLarge extends DomainError {
    override readonly name = 'PageTooLarge';

    constructor(message = 'A page may hold at most 2 MB of text and images.') {
        super(message);
    }
}

/** The version is not the one waiting for approval. */
export class PageVersionNotPending extends DomainError {
    override readonly name = 'PageVersionNotPending';

    constructor() {
        super('That version of the page is not waiting for approval.');
    }
}
