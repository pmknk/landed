import type { PipelineProblem } from '@landed/contracts';
import { DomainError } from '@landed/kernel';

/** Only an Owner or an Admin may change a project's pipeline. */
export class NotAllowedToEditPipeline extends DomainError {
    override readonly name = 'NotAllowedToEditPipeline';

    constructor() {
        super('Only an Owner or an Admin may change a pipeline.');
    }
}

/** The map breaks the pipeline's rules; `problems` says where. */
export class InvalidPipeline extends DomainError {
    override readonly name = 'InvalidPipeline';

    constructor(readonly problems: readonly PipelineProblem[]) {
        super('The pipeline has problems.');
    }
}

/**
 * The pipeline was saved by someone else since the version the person edited, so this save
 * would overwrite that change.
 */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('It was changed by someone else; load it again and retry.');
    }
}

/** A webhook the project does not have. */
export class WaitHookNotFound extends DomainError {
    override readonly name = 'WaitHookNotFound';

    constructor() {
        super('There is no such webhook.');
    }
}
