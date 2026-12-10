import { DomainError } from '@landed/kernel';

/**
 * The agent is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class AgentNotFound extends DomainError {
    override readonly name = 'AgentNotFound';

    constructor() {
        super('The agent was not found.');
    }
}

/**
 * The skill is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class SkillNotFound extends DomainError {
    override readonly name = 'SkillNotFound';

    constructor() {
        super('The skill was not found.');
    }
}

/** Only an Owner or an Admin may create, edit or delete agents and skills. */
export class NotAllowedToEditLibrary extends DomainError {
    override readonly name = 'NotAllowedToEditLibrary';

    constructor() {
        super('Only an Owner or an Admin may change agents and skills.');
    }
}

/** Another skill of the workspace already has this folder name. */
export class SkillFolderTaken extends DomainError {
    override readonly name = 'SkillFolderTaken';

    constructor() {
        super('Another skill of the workspace has this folder name.');
    }
}

/** The agent lists a skill the workspace does not have. */
export class UnknownSkill extends DomainError {
    override readonly name = 'UnknownSkill';

    constructor() {
        super('The agent lists a skill the workspace does not have.');
    }
}

/**
 * The agent or skill was saved by someone else since the version the person edited, so this
 * save would overwrite that change.
 */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('It was changed by someone else; load it again and retry.');
    }
}
