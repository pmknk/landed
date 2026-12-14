import { DomainError } from '@landed/kernel';

/**
 * The test is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class TestNotFound extends DomainError {
    override readonly name = 'TestNotFound';

    constructor() {
        super('The test was not found.');
    }
}

/** Only an Owner or an Admin may create, edit, accept or delete tests. */
export class NotAllowedToEditTests extends DomainError {
    override readonly name = 'NotAllowedToEditTests';

    constructor() {
        super('Only an Owner or an Admin may change tests.');
    }
}

/** Another test of the workspace has this id. */
export class TestKeyTaken extends DomainError {
    override readonly name = 'TestKeyTaken';

    constructor(readonly key: string) {
        super(`Another test of the workspace has the id ${key}.`);
    }
}

/** A test's text cannot be saved: no front matter, no id, a bad id or no title. */
export class InvalidTest extends DomainError {
    override readonly name = 'InvalidTest';

    constructor(readonly problems: readonly string[]) {
        super(problems.join(' '));
    }
}

/** The test was saved by someone else since the version that was edited. */
export class TestChanged extends DomainError {
    override readonly name = 'TestChanged';

    constructor() {
        super('The test changed since it was opened.');
    }
}

/** A running job of the calling worker with test tools has no such id. */
export class TestJobNotFound extends DomainError {
    override readonly name = 'TestJobNotFound';

    constructor() {
        super('The job was not found.');
    }
}
