import { Catch, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import {
    AuthErrorCode,
    AgentChatErrorCode,
    ChatErrorCode,
    ConductorErrorCode,
    InboxErrorCode,
    JobErrorCode,
    LibraryErrorCode,
    PipelineErrorCode,
    ProjectErrorCode,
    RepositoryErrorCode,
    TestRunErrorCode,
    TestingErrorCode,
    TicketErrorCode,
    TicketWorktreeErrorCode,
    WaitHookErrorCode,
    PageErrorCode,
    ProposalErrorCode,
    WorkerErrorCode,
    WorkspaceErrorCode,
} from '@landed/contracts';
import { SignInThrottled } from '@landed/identity';
import { InvalidSubPipeline } from '@landed/library';
import { InvalidPipeline } from '@landed/pipeline';
import { RepositoryInUse } from '@landed/project';
import { NotAllowedToEditPage, PageTooLarge, TerminalOpenFailed } from '@landed/worker';
import { DomainError } from '@landed/kernel';
import { ConductorRefused } from '@landed/run';
import { InvalidTest } from '@landed/testing';
import type { Response } from 'express';
import { HttpHeader } from './http-header';

/**
 * The codes the API answers outside `AuthErrorCode`, `WorkspaceErrorCode`, `WorkerErrorCode`,
 * `LibraryErrorCode` and `ProjectErrorCode`: the web shows its generic error for them.
 */
export const GenericErrorCode = {
    Conflict: 'Conflict',
    Forbidden: 'Forbidden',
} as const;
export type GenericErrorCode = (typeof GenericErrorCode)[keyof typeof GenericErrorCode];

/** How the API answers one domain error: its status and, unless the body is empty, its code. */
interface DomainErrorAnswer {
    readonly status: HttpStatus;
    readonly code?:
        | AuthErrorCode
        | WorkspaceErrorCode
        | WorkerErrorCode
        | LibraryErrorCode
        | ProjectErrorCode
        | RepositoryErrorCode
        | PipelineErrorCode
        | TicketErrorCode
        | TicketWorktreeErrorCode
        | InboxErrorCode
        | JobErrorCode
        | TestRunErrorCode
        | TestingErrorCode
        | ChatErrorCode
        | ConductorErrorCode
        | AgentChatErrorCode
        | WaitHookErrorCode
        | PageErrorCode
        | ProposalErrorCode
        | GenericErrorCode;
}

/**
 * The answer to each domain error the API answers, by the error's name; any other one is a
 * 500. The codes are named through `AuthErrorCode.enum`, `WorkspaceErrorCode.enum` and
 * `WorkerErrorCode.enum`, not
 * taken from the error's name: a renamed error class or a misspelt code fails to compile
 * instead of reaching the web app as a code it does not know.
 */
export const DOMAIN_ERROR_ANSWERS = {
    InvalidCredentials: {
        status: HttpStatus.UNAUTHORIZED,
        code: AuthErrorCode.enum.InvalidCredentials,
    },
    // The right password for a disabled user is answered like a wrong one: the contract has
    // no code of its own for it.
    AccountDisabled: {
        status: HttpStatus.UNAUTHORIZED,
        code: AuthErrorCode.enum.InvalidCredentials,
    },
    SessionExpired: { status: HttpStatus.UNAUTHORIZED, code: AuthErrorCode.enum.SessionExpired },
    // Too many failed sign-ins for the email or from the address; `Retry-After` says how long.
    SignInThrottled: {
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: AuthErrorCode.enum.SignInThrottled,
    },
    // Failed sign-ins cannot be counted, so none is let through. An empty body: the web
    // shows its generic "couldn't reach Landed".
    SignInUnavailable: { status: HttpStatus.SERVICE_UNAVAILABLE },
    // A sign-up with an email another user has.
    EmailAlreadyInUse: { status: HttpStatus.CONFLICT, code: AuthErrorCode.enum.EmailTaken },
    // A sign-up while the deployment allows no new accounts (`LANDED_SIGNUP=off`).
    SignUpClosed: { status: HttpStatus.FORBIDDEN, code: AuthErrorCode.enum.SignUpClosed },
    // A user who already belongs to a workspace asked to create one.
    AlreadyInAWorkspace: {
        status: HttpStatus.CONFLICT,
        code: WorkspaceErrorCode.enum.AlreadyInAWorkspace,
    },
    // A workspace that does not exist, or a caller who is not its member: one answer, so it
    // does not tell whether the workspace exists.
    WorkspaceNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: WorkspaceErrorCode.enum.WorkspaceNotFound,
    },
    // The usage of a workspace the caller is not a member of reads as no workspace.
    UsageNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: WorkspaceErrorCode.enum.WorkspaceNotFound,
    },
    // A Member asked to rename the workspace: only an Owner or an Admin may.
    NotAllowedToRenameWorkspace: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // A worker that does not exist in the workspace, or a caller who is not its member: one
    // answer, so it does not tell whether the workspace exists.
    WorkerNotFound: { status: HttpStatus.NOT_FOUND, code: WorkerErrorCode.enum.WorkerNotFound },
    // A worker route with no token, a malformed one, or one no worker has (replaced, deleted).
    InvalidWorkerToken: {
        status: HttpStatus.UNAUTHORIZED,
        code: WorkerErrorCode.enum.InvalidWorkerToken,
    },
    // An agent or a skill the workspace does not have, or a caller who is not its member.
    AgentNotFound: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.AgentNotFound },
    SkillNotFound: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.SkillNotFound },
    // A Member asked to change an agent, a skill or a block: only an Owner or an Admin may.
    NotAllowedToEditLibrary: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // A Member asked to let an agent run every command: only an Owner or an Admin may.
    NotAllowedToAllowAllCommands: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // Another skill of the workspace has the folder name.
    SkillFolderTaken: { status: HttpStatus.CONFLICT, code: LibraryErrorCode.enum.SkillFolderTaken },
    // An instruction the workspace does not have, or a caller who is not its member.
    InstructionNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: LibraryErrorCode.enum.InstructionNotFound,
    },
    // Another instruction of the workspace has the name.
    InstructionNameTaken: {
        status: HttpStatus.CONFLICT,
        code: LibraryErrorCode.enum.InstructionNameTaken,
    },
    // An MCP server the workspace does not have, or a caller who is not its member.
    McpServerNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: LibraryErrorCode.enum.McpServerNotFound,
    },
    // Another MCP server of the workspace has the name.
    McpServerNameTaken: {
        status: HttpStatus.CONFLICT,
        code: LibraryErrorCode.enum.McpServerNameTaken,
    },
    // An agent that attaches an MCP server the workspace does not have.
    UnknownMcpServer: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.UnknownMcpServer,
    },
    // An agent that attaches a server from workers nobody enabled for agents.
    WorkerMcpServerNotEnabled: {
        status: HttpStatus.CONFLICT,
        code: LibraryErrorCode.enum.WorkerMcpServerNotEnabled,
    },
    // "Forget" a server from workers that a worker still reports.
    WorkerMcpServerStillReported: {
        status: HttpStatus.CONFLICT,
        code: LibraryErrorCode.enum.WorkerMcpServerStillReported,
    },
    // "Forget" a server from workers that an agent still attaches.
    WorkerMcpServerInUse: {
        status: HttpStatus.CONFLICT,
        code: LibraryErrorCode.enum.WorkerMcpServerInUse,
    },
    // A memory the workspace does not have, or a caller who is not its member.
    MemoryNotFound: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.MemoryNotFound },
    // Another memory of the same scope has the name.
    MemoryNameTaken: { status: HttpStatus.CONFLICT, code: LibraryErrorCode.enum.MemoryNameTaken },
    // An agent that attaches an instruction the workspace does not have.
    UnknownInstruction: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.UnknownInstruction,
    },
    // An agent that lists a skill the workspace does not have.
    UnknownSkill: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.UnknownSkill,
    },
    // A block the workspace does not have, or a caller who is not its member.
    BlockNotFound: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.BlockNotFound },
    // An agent that lists a block the workspace does not have as a tool.
    UnknownBlock: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.UnknownBlock,
    },
    // A save that would turn a block into the other kind.
    BlockKindChanged: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.BlockKindChanged,
    },
    // An agent's rule or check that does not fit its block.
    InvalidAgentRule: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.InvalidAgentRule,
    },
    // A version an agent, a skill or a block never had.
    VersionNotFound: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.VersionNotFound },
    // A project the workspace does not have, or a caller who is not its member.
    ProjectNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: ProjectErrorCode.enum.ProjectNotFound,
    },
    // A Member asked to change a project: only an Owner or an Admin may.
    NotAllowedToEditProjects: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // Another project of the workspace has the key.
    ProjectKeyTaken: { status: HttpStatus.CONFLICT, code: ProjectErrorCode.enum.ProjectKeyTaken },
    // A repository location on a worker the workspace does not have.
    UnknownWorker: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: RepositoryErrorCode.enum.UnknownWorker,
    },
    // A project's default repository the workspace does not have.
    UnknownRepository: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ProjectErrorCode.enum.UnknownRepository,
    },
    // A ticket's repository the workspace does not have.
    UnknownTicketRepository: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TicketErrorCode.enum.UnknownRepository,
    },
    // A repository the workspace does not have, or a caller who is not its member.
    RepositoryNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: RepositoryErrorCode.enum.RepositoryNotFound,
    },
    // Another repository of the workspace has the key.
    RepositoryKeyTaken: {
        status: HttpStatus.CONFLICT,
        code: RepositoryErrorCode.enum.RepositoryKeyTaken,
    },
    // A delete, or a key rename, of a repository that is used; the body lists the uses.
    RepositoryInUse: {
        status: HttpStatus.CONFLICT,
        code: RepositoryErrorCode.enum.RepositoryInUse,
    },
    // A Member asked to save a pipeline: only an Owner or an Admin may.
    NotAllowedToEditPipeline: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // A pipeline map that breaks the rules; the body also lists its `problems`.
    InvalidPipeline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: PipelineErrorCode.enum.InvalidPipeline,
    },
    // A sub-pipeline whose map breaks the rules; the body also lists its `problems`.
    InvalidSubPipeline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.InvalidSubPipeline,
    },
    // A ticket the project does not have, or a caller who is not a member.
    TicketNotFound: { status: HttpStatus.NOT_FOUND, code: TicketErrorCode.enum.TicketNotFound },
    // A ticket of a project whose pipeline is not saved, or breaks the rules.
    PipelineNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: PipelineErrorCode.enum.PipelineNotFound,
    },
    UnknownPickPipeline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: PipelineErrorCode.enum.PipelineNotFound,
    },
    PipelineIsDefault: {
        status: HttpStatus.CONFLICT,
        code: PipelineErrorCode.enum.PipelineIsDefault,
    },
    PipelineInUse: { status: HttpStatus.CONFLICT, code: PipelineErrorCode.enum.PipelineInUse },
    TooManyPipelines: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: PipelineErrorCode.enum.TooManyPipelines,
    },
    UnknownParentTicket: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TicketErrorCode.enum.UnknownParentTicket,
    },
    UnknownTicketPipeline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TicketErrorCode.enum.UnknownPipeline,
    },
    PipelineNotReady: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TicketErrorCode.enum.PipelineNotReady,
    },
    // A test run that needs a repository without a folder on the worker it picked.
    RepositoryNotOnWorker: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TestRunErrorCode.enum.RepositoryNotOnWorker,
    },
    // A Member asked to save a skill to a repository.
    NotAllowedToUseRepository: {
        status: HttpStatus.FORBIDDEN,
        code: TestRunErrorCode.enum.NotAllowedToUseRepository,
    },
    // A ticket whose folder Landed does not know, or that was removed.
    NoTicketWorktree: {
        status: HttpStatus.NOT_FOUND,
        code: TicketWorktreeErrorCode.enum.NoTicketWorktree,
    },
    // A ticket folder removed while the ticket runs or has a job that is not over.
    TicketBusy: { status: HttpStatus.CONFLICT, code: TicketWorktreeErrorCode.enum.TicketBusy },
    // A retry of a ticket that is not stuck.
    TicketNotStuck: { status: HttpStatus.CONFLICT, code: TicketErrorCode.enum.TicketNotStuck },
    // An action on a ticket that is done or stopped.
    TicketFinished: { status: HttpStatus.CONFLICT, code: TicketErrorCode.enum.TicketFinished },
    StepCannotRun: { status: HttpStatus.CONFLICT, code: TicketErrorCode.enum.StepCannotRun },
    ConductorNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: ConductorErrorCode.enum.ConductorNotFound,
    },
    ConductorRefused: {
        status: HttpStatus.CONFLICT,
        code: ConductorErrorCode.enum.ConductorRefused,
    },
    // An edit, a delete or a start of a ticket that is not a draft.
    TicketNotDraft: { status: HttpStatus.CONFLICT, code: TicketErrorCode.enum.TicketNotDraft },
    // "Start again" of a ticket that is not done or stopped.
    TicketNotFinished: {
        status: HttpStatus.CONFLICT,
        code: TicketErrorCode.enum.TicketNotFinished,
    },
    // A ticket type the project does not have.
    UnknownTicketType: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TicketErrorCode.enum.UnknownTicketType,
    },
    // An Inbox item the workspace does not have, or a caller who is not its member.
    InboxItemNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: InboxErrorCode.enum.InboxItemNotFound,
    },
    // An item someone already answered, or that its ticket left behind.
    InboxItemClosed: { status: HttpStatus.CONFLICT, code: InboxErrorCode.enum.InboxItemClosed },
    // An answer that does not fit the question.
    InvalidAnswer: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: InboxErrorCode.enum.InvalidAnswer,
    },
    // A job of another worker, or none at all.
    JobNotFound: { status: HttpStatus.NOT_FOUND, code: JobErrorCode.enum.JobNotFound },
    // A report on a job that is over.
    JobOver: { status: HttpStatus.CONFLICT, code: JobErrorCode.enum.JobOver },
    // A save that lost a race the use case did not settle itself: the client may retry.
    ConcurrencyError: { status: HttpStatus.CONFLICT, code: GenericErrorCode.Conflict },
    // A child run another worker's job started, or none.
    ChildRunNotFound: { status: HttpStatus.NOT_FOUND, code: JobErrorCode.enum.ChildRunNotFound },
    // A test run of another workspace, or a caller who is not a member.
    TestRunNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: TestRunErrorCode.enum.TestRunNotFound,
    },
    // A test run asked of a worker that is not online.
    WorkerOffline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TestRunErrorCode.enum.WorkerOffline,
    },
    // A read of a machine's own skills on a worker that did not opt in.
    GlobalSkillsNotShown: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TestRunErrorCode.enum.GlobalSkillsNotShown,
    },
    // Only an Owner, an Admin or the person who added a worker changes its settings.
    NotAllowedToEditWorker: {
        status: HttpStatus.FORBIDDEN,
        code: WorkerErrorCode.enum.NotAllowedToEditWorker,
    },
    // Terminals on a worker: only its creator, an Owner or an Admin; and only when it is on.
    NotAllowedToUseTerminal: {
        status: HttpStatus.FORBIDDEN,
        code: WorkerErrorCode.enum.NotAllowedToUseTerminal,
    },
    TerminalOff: { status: HttpStatus.CONFLICT, code: WorkerErrorCode.enum.TerminalOff },
    // Pages: unknown or hidden, who may change or approve one, and what a copy may hold.
    PageNotFound: { status: HttpStatus.NOT_FOUND, code: PageErrorCode.enum.PageNotFound },
    NotAllowedToEditPage: {
        status: HttpStatus.FORBIDDEN,
        code: PageErrorCode.enum.NotAllowedToEditPage,
    },
    NotAllowedToReviewPage: {
        status: HttpStatus.FORBIDDEN,
        code: PageErrorCode.enum.NotAllowedToReviewPage,
    },
    PageFolderNotAllowed: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: PageErrorCode.enum.PageFolderNotAllowed,
    },
    PageTooLarge: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: PageErrorCode.enum.PageTooLarge,
    },
    PageVersionNotPending: {
        status: HttpStatus.CONFLICT,
        code: PageErrorCode.enum.PageVersionNotPending,
    },
    TerminalUnavailable: {
        status: HttpStatus.CONFLICT,
        code: WorkerErrorCode.enum.TerminalUnavailable,
    },
    TerminalSessionNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: WorkerErrorCode.enum.TerminalSessionNotFound,
    },
    TerminalOpenFailed: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: WorkerErrorCode.enum.TerminalOpenFailed,
    },
    // A skill file whose bytes were never uploaded.
    UnknownSkillBlob: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: LibraryErrorCode.enum.UnknownSkillBlob,
    },
    // A Wait block's webhook token that no block has.
    WaitHookNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: WaitHookErrorCode.enum.WaitHookNotFound,
    },
    // A webhook call whose `X-Landed-Signature` is missing or wrong.
    InvalidSignature: {
        status: HttpStatus.UNAUTHORIZED,
        code: WaitHookErrorCode.enum.InvalidSignature,
    },
    // A correctly signed webhook call whose body is not JSON.
    InvalidPayload: {
        status: HttpStatus.BAD_REQUEST,
        code: WaitHookErrorCode.enum.InvalidPayload,
    },
    // "Ask AI": another person's conversation answers as one that does not exist.
    ChatConversationNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: ChatErrorCode.enum.ChatConversationNotFound,
    },
    ChatBusy: { status: HttpStatus.CONFLICT, code: ChatErrorCode.enum.ChatBusy },
    // Ask AI's proposals: a warning not confirmed, a suggestion the answer does not hold, a
    // person's ticket update that does not fit.
    ProposalNeedsConfirmation: {
        status: HttpStatus.CONFLICT,
        code: ProposalErrorCode.enum.ProposalNeedsConfirmation,
    },
    ProposalNotFound: {
        status: HttpStatus.NOT_FOUND,
        code: ProposalErrorCode.enum.ProposalNotFound,
    },
    InvalidTicketUpdate: { status: HttpStatus.UNPROCESSABLE_ENTITY },
    ChatNeedsProject: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ChatErrorCode.enum.ChatNeedsProject,
    },
    ChatTooLong: { status: HttpStatus.CONFLICT, code: ChatErrorCode.enum.ChatTooLong },
    // Chats with an agent.
    ChatSpendLimitReached: {
        status: HttpStatus.CONFLICT,
        code: AgentChatErrorCode.enum.ChatSpendLimitReached,
    },
    ChatAgentNotFound: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: AgentChatErrorCode.enum.ChatAgentNotFound,
    },
    ChatNotWaiting: { status: HttpStatus.CONFLICT, code: AgentChatErrorCode.enum.ChatNotWaiting },
    ChatMemoryNameTaken: {
        status: HttpStatus.CONFLICT,
        code: AgentChatErrorCode.enum.ChatMemoryNameTaken,
    },
    NoWorkerOnline: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: AgentChatErrorCode.enum.NoWorkerOnline,
    },
    ChatMcpServerUnknown: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: AgentChatErrorCode.enum.ChatMcpServerUnknown,
    },
    ChatMcpServerNotEnabled: {
        status: HttpStatus.CONFLICT,
        code: AgentChatErrorCode.enum.ChatMcpServerNotEnabled,
    },
    ChatMcpServerNeedsAdmin: {
        status: HttpStatus.FORBIDDEN,
        code: AgentChatErrorCode.enum.ChatMcpServerNeedsAdmin,
    },
    NotAllowedToChangeChatSettings: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // Tests: unknown, an id another test has, a text without id or title, a stale edit.
    TestNotFound: { status: HttpStatus.NOT_FOUND, code: TestingErrorCode.enum.TestNotFound },
    TestJobNotFound: { status: HttpStatus.NOT_FOUND, code: JobErrorCode.enum.JobNotFound },
    TestKeyTaken: { status: HttpStatus.CONFLICT, code: TestingErrorCode.enum.TestKeyTaken },
    InvalidTest: {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: TestingErrorCode.enum.InvalidTest,
    },
    TestChanged: { status: HttpStatus.CONFLICT, code: TestingErrorCode.enum.TestChanged },
    NotAllowedToEditTests: {
        status: HttpStatus.FORBIDDEN,
        code: WorkspaceErrorCode.enum.NotAllowedForRole,
    },
    // A task for an agent the workspace does not have.
    UnknownTaskAgent: { status: HttpStatus.NOT_FOUND, code: LibraryErrorCode.enum.AgentNotFound },
} as const satisfies Readonly<Record<string, DomainErrorAnswer>>;

const ANSWERS: Readonly<Record<string, DomainErrorAnswer | undefined>> = DOMAIN_ERROR_ANSWERS;

/**
 * Maps domain errors to HTTP once (nestjs-conventions §5): the status and `{ code }`, plus the
 * `problems` of an `InvalidPipeline` and the `uses` of a `RepositoryInUse`.
 */
@Catch(DomainError)
export class DomainErrorFilter extends BaseExceptionFilter {
    override catch(error: DomainError, host: ArgumentsHost): void {
        const answer = ANSWERS[error.name];
        if (answer === undefined) {
            super.catch(error, host);
            return;
        }
        const res = host.switchToHttp().getResponse<Response>().status(answer.status);
        if (error instanceof SignInThrottled) {
            res.set(HttpHeader.RetryAfter, String(error.waitSeconds));
        }
        if (answer.code === undefined) {
            res.end();
            return;
        }
        if (error instanceof InvalidTest) {
            res.json({ code: answer.code, problems: error.problems });
            return;
        }
        if (error instanceof InvalidPipeline || error instanceof InvalidSubPipeline) {
            res.json({ code: answer.code, problems: error.problems });
            return;
        }
        if (error instanceof TerminalOpenFailed) {
            res.json({ code: answer.code, reason: error.reason });
            return;
        }
        if (
            error instanceof PageTooLarge ||
            error instanceof NotAllowedToEditPage ||
            error instanceof ConductorRefused
        ) {
            res.json({ code: answer.code, message: error.message });
            return;
        }
        if (error instanceof RepositoryInUse) {
            res.json({ code: answer.code, uses: error.uses });
            return;
        }
        res.json({ code: answer.code });
    }
}
