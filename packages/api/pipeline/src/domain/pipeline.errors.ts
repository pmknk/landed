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

/** A pipeline the project does not have. */
export class PipelineNotFound extends DomainError {
    override readonly name = 'PipelineNotFound';

    constructor() {
        super('The project has no such pipeline.');
    }
}

/** A pick rule names a pipeline the project does not have. */
export class UnknownPickPipeline extends DomainError {
    override readonly name = 'UnknownPickPipeline';

    constructor() {
        super('A rule names a pipeline the project does not have.');
    }
}

/** The project's default pipeline cannot be deleted. */
export class PipelineIsDefault extends DomainError {
    override readonly name = 'PipelineIsDefault';

    constructor() {
        super("The project's default pipeline cannot be deleted; make another one the default.");
    }
}

/** A ticket is running on the pipeline, so it cannot be deleted. */
export class PipelineInUse extends DomainError {
    override readonly name = 'PipelineInUse';

    constructor() {
        super('A ticket is running on this pipeline.');
    }
}

/** The project has as many pipelines as it may. */
export class TooManyPipelines extends DomainError {
    override readonly name = 'TooManyPipelines';

    constructor() {
        super('The project has as many pipelines as it may.');
    }
}
