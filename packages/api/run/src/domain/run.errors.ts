import { DomainError } from '@landed/kernel';

/** A ticket the workspace does not have, or a caller who is not its member. */
export class TicketNotFound extends DomainError {
    override readonly name = 'TicketNotFound';

    constructor() {
        super('There is no such ticket.');
    }
}

/** The project's pipeline is not saved yet, or it breaks the rules: no ticket can start. */
export class PipelineNotReady extends DomainError {
    override readonly name = 'PipelineNotReady';

    constructor() {
        super("The project's pipeline must be saved, without problems, before a ticket runs.");
    }
}

/** A ticket names a repository the workspace does not have. */
export class UnknownTicketRepository extends DomainError {
    override readonly name = 'UnknownTicketRepository';

    constructor() {
        super('The ticket names a repository the workspace does not have.');
    }
}

/** A test run needs a repository that has no folder on the worker it picked. */
export class RepositoryNotOnWorker extends DomainError {
    override readonly name = 'RepositoryNotOnWorker';

    constructor() {
        super('A repository the test needs has no folder on this worker.');
    }
}

/** A Member asked to read or save skills in a repository: only an Owner or an Admin may. */
export class NotAllowedToUseRepository extends DomainError {
    override readonly name = 'NotAllowedToUseRepository';

    constructor() {
        super('Only an Owner or an Admin may read or save skills in a repository.');
    }
}

/** A Member asked to test an agent that may run every command: only an Owner or an Admin may. */
export class NotAllowedToAllowAllCommands extends DomainError {
    override readonly name = 'NotAllowedToAllowAllCommands';

    constructor() {
        super('Only an Owner or an Admin may run an agent that may run every command.');
    }
}

/** Retry asked of a ticket that is not stuck. */
export class TicketNotStuck extends DomainError {
    override readonly name = 'TicketNotStuck';

    constructor() {
        super('Only a stuck ticket can run its block again.');
    }
}

/** "Restart step" or "Run from this step" of a block that cannot run again now. */
export class StepCannotRun extends DomainError {
    override readonly name = 'StepCannotRun';

    constructor() {
        super('This step cannot run again now.');
    }
}

/** An action on a ticket that is done or stopped. */
export class TicketFinished extends DomainError {
    override readonly name = 'TicketFinished';

    constructor() {
        super('The ticket is done or stopped.');
    }
}

/** An edit, a delete or a start of a ticket that is no longer a draft. */
export class TicketNotDraft extends DomainError {
    override readonly name = 'TicketNotDraft';

    constructor() {
        super('Only a draft can be edited, deleted or started.');
    }
}

/** "Start again" of a ticket that is not done or stopped, or is not a pipeline ticket. */
export class TicketNotFinished extends DomainError {
    override readonly name = 'TicketNotFinished';

    constructor() {
        super('Only a pipeline ticket that is done or stopped can start again.');
    }
}

/** A ticket type the project does not have. */
export class UnknownTicketType extends DomainError {
    override readonly name = 'UnknownTicketType';

    constructor() {
        super("The ticket's type is not one of the project's ticket types.");
    }
}

/** An Inbox item the workspace does not have, or a caller who is not its member. */
export class InboxItemNotFound extends DomainError {
    override readonly name = 'InboxItemNotFound';

    constructor() {
        super('There is no such Inbox item.');
    }
}

/** An Inbox item that someone already answered, or that its ticket left behind. */
export class InboxItemClosed extends DomainError {
    override readonly name = 'InboxItemClosed';

    constructor() {
        super('Someone already answered it, or its ticket moved on.');
    }
}

/** An answer without an output the block has, without that output's fields, or without text. */
export class InvalidAnswer extends DomainError {
    override readonly name = 'InvalidAnswer';

    constructor() {
        super('The answer does not match the question.');
    }
}

/** A job that does not exist, or belongs to another worker. */
export class JobNotFound extends DomainError {
    override readonly name = 'JobNotFound';

    constructor() {
        super('There is no such job for this worker.');
    }
}

/** A report on a job that is finished, failed, lost or cancelled. */
export class JobOver extends DomainError {
    override readonly name = 'JobOver';

    constructor() {
        super('The job is over.');
    }
}

/** A save lost a race with another one. */
export class ConcurrencyError extends DomainError {
    override readonly name = 'ConcurrencyError';

    constructor() {
        super('It was changed meanwhile; load it again and retry.');
    }
}

/** A child run the worker's job did not start, or one of another workspace. */
export class ChildRunNotFound extends DomainError {
    override readonly name = 'ChildRunNotFound';

    constructor() {
        super('There is no such child run.');
    }
}

/** A test run the workspace does not have, or a caller who is not its member. */
export class TestRunNotFound extends DomainError {
    override readonly name = 'TestRunNotFound';

    constructor() {
        super('There is no such test run.');
    }
}

/** A test run asked of a worker that is not online. */
export class WorkerOffline extends DomainError {
    override readonly name = 'WorkerOffline';

    constructor() {
        super('The worker must be online to run a test.');
    }
}

/** A task asked of an agent the workspace does not have. */
export class UnknownTaskAgent extends DomainError {
    override readonly name = 'UnknownTaskAgent';

    constructor() {
        super('There is no such agent.');
    }
}

/** A webhook call to a token no Wait block has. */
export class WaitHookNotFound extends DomainError {
    override readonly name = 'WaitHookNotFound';

    constructor() {
        super('There is no such webhook.');
    }
}

/** A webhook call whose signature is missing or does not match its body. */
export class InvalidSignature extends DomainError {
    override readonly name = 'InvalidSignature';

    constructor() {
        super('The signature does not match the body.');
    }
}

/** A webhook call whose body is not JSON. */
export class InvalidPayload extends DomainError {
    override readonly name = 'InvalidPayload';

    constructor() {
        super('The body is not JSON.');
    }
}

/** A conversation that does not exist, or one of another person: one answer for both. */
export class ChatConversationNotFound extends DomainError {
    override readonly name = 'ChatConversationNotFound';

    constructor() {
        super('There is no such conversation.');
    }
}

/** A message sent while the conversation's last answer is not over. */
export class ChatBusy extends DomainError {
    override readonly name = 'ChatBusy';

    constructor() {
        super('Wait for the answer, or stop it, before you send another message.');
    }
}

/** "Let Claude look at the code" without a project to read. */
export class ChatNeedsProject extends DomainError {
    override readonly name = 'ChatNeedsProject';

    constructor() {
        super("Claude can look at the code from a project's pipeline or a ticket only.");
    }
}

/** A conversation that holds as many messages as one may. */
export class ChatTooLong extends DomainError {
    override readonly name = 'ChatTooLong';

    constructor() {
        super('This conversation is full: start a new one.');
    }
}

/** A Member asked to change what an "Ask AI" message may take: only an Owner or an Admin may. */
export class NotAllowedToChangeChatSettings extends DomainError {
    override readonly name = 'NotAllowedToChangeChatSettings';

    constructor() {
        super('Only an Owner or an Admin may change the limits of Ask AI.');
    }
}

/** The worker did not opt in to show its machine's own Claude Code skills in Landed. */
export class GlobalSkillsNotShown extends DomainError {
    override readonly name = 'GlobalSkillsNotShown';

    constructor() {
        super("The worker does not show its machine's own skills in Landed.");
    }
}

/** Usage of a workspace the caller is not a member of (or that does not exist). */
export class UsageNotFound extends DomainError {
    override readonly name = 'UsageNotFound';

    constructor() {
        super('There is no such workspace.');
    }
}

/** A ticket whose folder no job reported, or whose folder was removed. */
export class NoTicketWorktree extends DomainError {
    override readonly name = 'NoTicketWorktree';

    constructor() {
        super('Landed knows no folder of this ticket on a worker.');
    }
}

/** The ticket runs, or has a job that is not over: its folder stays. */
export class TicketBusy extends DomainError {
    override readonly name = 'TicketBusy';

    constructor() {
        super('The ticket is running; its folder can be removed once it is not.');
    }
}

/** A new sub-ticket names a parent the project does not have, or one that is a sub-ticket. */
export class UnknownParentTicket extends DomainError {
    override readonly name = 'UnknownParentTicket';

    constructor() {
        super('The project has no such ticket to be the parent.');
    }
}

/** A new ticket names a pipeline its project does not have. */
export class UnknownTicketPipeline extends DomainError {
    override readonly name = 'UnknownTicketPipeline';

    constructor() {
        super('The project has no such pipeline.');
    }
}

/** A chat that spent what its spend limit allows. */
export class ChatSpendLimitReached extends DomainError {
    override readonly name = 'ChatSpendLimitReached';

    constructor(limitUsd: number) {
        super(
            `This chat reached its spend limit of $${limitUsd.toFixed(2)}. Raise the limit to go on, or start a new chat.`,
        );
    }
}

/** A chat whose agent the library no longer has. */
export class ChatAgentNotFound extends DomainError {
    override readonly name = 'ChatAgentNotFound';

    constructor() {
        super(
            "The chat's agent was deleted from the library; start a new chat with another agent.",
        );
    }
}

/** An answer to a question the chat's agent does not wait on. */
export class ChatNotWaiting extends DomainError {
    override readonly name = 'ChatNotWaiting';

    constructor() {
        super('The agent does not wait for an answer to this question any more.');
    }
}

/** "Save as memory" from a chat under a name its scope already has. */
export class ChatMemoryNameTaken extends DomainError {
    override readonly name = 'ChatMemoryNameTaken';

    constructor(reason: string) {
        super(reason);
    }
}

/** A chat that found no online worker for it. */
export class NoWorkerOnline extends DomainError {
    override readonly name = 'NoWorkerOnline';

    constructor(withRepositories: boolean) {
        super(
            withRepositories
                ? 'No online worker has every repository of the project. Start a worker that has them, or pick no project.'
                : 'No worker of the workspace is online. Start one with landed worker.',
        );
    }
}

/** A person's update of a ticket (Ask AI) that does not fit, with why; nothing changed. */
export class InvalidTicketUpdate extends DomainError {
    override readonly name = 'InvalidTicketUpdate';
}

/** A chat attaches an MCP server the workspace does not have (any more). */
export class ChatMcpServerUnknown extends DomainError {
    override readonly name = 'ChatMcpServerUnknown';

    constructor() {
        super('That MCP server is not in the workspace any more. Pick another one.');
    }
}

/** A chat attaches a server from workers that no Owner or Admin enabled for agents. */
export class ChatMcpServerNotEnabled extends DomainError {
    override readonly name = 'ChatMcpServerNotEnabled';

    constructor(server: string) {
        super(
            `${server} is not enabled for agents. An Owner or an Admin turns it on in MCP servers › From workers.`,
        );
    }
}

/**
 * A Member attaches more than read-only tools of an MCP server to a chat: "All tools", "All
 * but", or a tool that may change data needs an Owner or an Admin, as attaching a server to
 * an agent does.
 */
export class ChatMcpServerNeedsAdmin extends DomainError {
    override readonly name = 'ChatMcpServerNeedsAdmin';

    constructor(server: string) {
        super(
            `Only an Owner or an Admin may let a chat use tools of ${server} that may change data. Attach its read-only tools, or ask an Admin.`,
        );
    }
}

/** A Conductor session the workspace does not have, or a caller who is not its member. */
export class ConductorNotFound extends DomainError {
    override readonly name = 'ConductorNotFound';

    constructor() {
        super('There is no such Conductor session.');
    }
}

/** A Conductor action that does not fit the session as it is; the message says why. */
export class ConductorRefused extends DomainError {
    override readonly name = 'ConductorRefused';
}
