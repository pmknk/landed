import type { PipelineProblem } from '@landed/contracts';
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

/** Only an Owner or an Admin may create, edit or delete agents, skills and blocks. */
export class NotAllowedToEditLibrary extends DomainError {
    override readonly name = 'NotAllowedToEditLibrary';

    constructor() {
        super('Only an Owner or an Admin may change agents, skills and blocks.');
    }
}

/** Only an Owner or an Admin may let an agent run every command. */
export class NotAllowedToAllowAllCommands extends DomainError {
    override readonly name = 'NotAllowedToAllowAllCommands';

    constructor() {
        super('Only an Owner or an Admin may let an agent run every command.');
    }
}

/** Another skill of the workspace already has this folder name. */
export class SkillFolderTaken extends DomainError {
    override readonly name = 'SkillFolderTaken';

    constructor() {
        super('Another skill of the workspace has this folder name.');
    }
}

/** A skill's binary file names bytes that were never uploaded to the workspace. */
export class UnknownSkillBlob extends DomainError {
    override readonly name = 'UnknownSkillBlob';

    constructor() {
        super("A skill file's bytes were never uploaded to the workspace.");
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

/**
 * The block is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class BlockNotFound extends DomainError {
    override readonly name = 'BlockNotFound';

    constructor() {
        super('The block was not found.');
    }
}

/** The agent lists a block the workspace does not have as a tool. */
export class UnknownBlock extends DomainError {
    override readonly name = 'UnknownBlock';

    constructor() {
        super('The agent lists a block the workspace does not have.');
    }
}

/** A save would turn the block into the other kind; a block keeps the kind it was made with. */
export class BlockKindChanged extends DomainError {
    override readonly name = 'BlockKindChanged';

    constructor() {
        super('A block keeps its kind.');
    }
}

/**
 * A rule or a check that does not fit its block: a rule input the block does not have, or a
 * custom check whose block is not a script block.
 */
export class InvalidAgentRule extends DomainError {
    override readonly name = 'InvalidAgentRule';

    constructor() {
        super('A rule or a check does not fit its block.');
    }
}

/** The item has no saved version with this number. */
export class VersionNotFound extends DomainError {
    override readonly name = 'VersionNotFound';

    constructor() {
        super('The version was not found.');
    }
}

/** A sub-pipeline whose map breaks the rules; `problems` says where. */
export class InvalidSubPipeline extends DomainError {
    override readonly name = 'InvalidSubPipeline';

    constructor(readonly problems: readonly PipelineProblem[]) {
        super('The sub-pipeline has problems.');
    }
}

/**
 * The instruction is unknown, belongs to another workspace, or the caller is not a member of
 * the workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class InstructionNotFound extends DomainError {
    override readonly name = 'InstructionNotFound';

    constructor() {
        super('The instruction was not found.');
    }
}

/** Another instruction of the workspace already has this name. */
export class InstructionNameTaken extends DomainError {
    override readonly name = 'InstructionNameTaken';

    constructor() {
        super('Another instruction of the workspace has this name.');
    }
}

/** The agent attaches a Landed instruction the workspace does not have. */
export class UnknownInstruction extends DomainError {
    override readonly name = 'UnknownInstruction';

    constructor() {
        super('The agent attaches an instruction the workspace does not have.');
    }
}

/**
 * The memory is unknown, belongs to another workspace, or the caller is not a member of the
 * workspace: one answer for all three, so a refusal does not tell that a workspace exists.
 */
export class MemoryNotFound extends DomainError {
    override readonly name = 'MemoryNotFound';

    constructor() {
        super('The memory was not found.');
    }
}

/** Another memory of the same scope already has this name. */
export class MemoryNameTaken extends DomainError {
    override readonly name = 'MemoryNameTaken';

    constructor() {
        super('Another memory of this scope has this name.');
    }
}

/**
 * The MCP server is unknown, belongs to another workspace, or the caller is not a member of
 * the workspace: one answer for all three.
 */
export class McpServerNotFound extends DomainError {
    override readonly name = 'McpServerNotFound';

    constructor() {
        super('The MCP server was not found.');
    }
}

/** Another MCP server of the workspace has this name. */
export class McpServerNameTaken extends DomainError {
    override readonly name = 'McpServerNameTaken';

    constructor() {
        super('Another MCP server of the workspace has this name.');
    }
}

/** The agent attaches an MCP server the workspace does not have. */
export class UnknownMcpServer extends DomainError {
    override readonly name = 'UnknownMcpServer';

    constructor() {
        super('The agent attaches an MCP server the workspace does not have.');
    }
}

/** "Forget" a server from workers that a worker still reports (it would come back). */
export class WorkerMcpServerStillReported extends DomainError {
    override readonly name = 'WorkerMcpServerStillReported';

    constructor() {
        super('A worker still reports this server: remove it from Claude Code there first.');
    }
}

/** "Forget" a server from workers that an agent still attaches. */
export class WorkerMcpServerInUse extends DomainError {
    override readonly name = 'WorkerMcpServerInUse';

    constructor(readonly agentNames: readonly string[]) {
        super(`Agents still attach this server: ${agentNames.join(', ')}. Detach it first.`);
    }
}

/**
 * The agent attaches a server from workers that no Owner or Admin turned on for agents
 * ("Enable for agents"): a server from a machine's own config is unknown code until then.
 */
export class WorkerMcpServerNotEnabled extends DomainError {
    override readonly name = 'WorkerMcpServerNotEnabled';

    constructor(readonly serverName: string) {
        super(`${serverName} is not enabled for agents: an Owner or an Admin turns it on first.`);
    }
}
