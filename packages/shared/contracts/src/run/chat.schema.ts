import { ConductorTurnKind } from './conductor.schema';
import { z } from 'zod';
import { testToolsOf } from '../testing/test-tools';
import {
    AgentModel,
    AgentName,
    MAX_AGENT_DESCRIPTION_LENGTH,
    MAX_AGENT_INSTRUCTIONS_LENGTH,
} from '../library/agent.schema';
import { TOOLS_SERVER } from '../library/claude-command';
import { MAX_SKILL_TEXT_LENGTH, SkillFolderName } from '../library/skill.schema';
import { PipelineId } from '../pipeline/pipeline.schema';
import { ProjectId } from '../project/project.schema';
import { RepositoryKey } from '../project/repository.schema';
import { WorkerId } from '../worker/worker.schema';
import { ChatItemRef, MAX_PIPELINE_CHANGE_OPS, PipelineChangeOp } from './pipeline-change';
import { QuestionSuggestion, MAX_QUESTION_SUGGESTIONS } from './inbox.schema';
import { PROPOSAL_INPUTS, ProposalKind, ProposalMeta } from './chat-proposals';
import { MAX_TICKET_DESCRIPTION_LENGTH } from './ticket.schema';

// "Ask AI": a person chats with Claude about their workspace from a panel docked in the
// workspace frame. Each message they send is one `chat` job on the worker they picked: the
// worker runs `claude -p` (a new session for the first message, `--resume <session>` after)
// with a read-only Landed tool server, streams the answer's text back as job progress, and
// finishes with the answer, its cost and its session. Claude changes nothing: it may only
// suggest changes (`suggest_change`), which the panel shows as cards a person who may edit
// the item applies with the normal editing APIs. Conversations are private to their person.
//
//   GET    /api/workspaces/:workspaceId/chat/conversations                → ChatConversationList
//   GET    /api/workspaces/:workspaceId/chat/conversations/:id            → ChatConversation
//   DELETE /api/workspaces/:workspaceId/chat/conversations/:id            → 204
//   POST   /api/workspaces/:workspaceId/chat/messages      SendChatMessageInput → 201 ChatConversation
//   POST   /api/workspaces/:workspaceId/chat/conversations/:id/stop       → ChatConversation
//   POST   /api/workspaces/:workspaceId/chat/conversations/:id/suggestions/:suggestionId/applied
//                                          ChatSuggestionApplied           → ChatConversation
//   POST   /api/workspaces/:workspaceId/chat/conversations/:id/suggestions/:suggestionId/dismissed
//                                                                         → ChatConversation
//   GET    /api/workspaces/:workspaceId/chat/settings                     → ChatSettings
//   PUT    /api/workspaces/:workspaceId/chat/settings  ChatSettings       → ChatSettings (Owner, Admin)
//
// The worker reads the workspace through read-only routes under its job (contracts
// `job.schema.ts`): `GET /api/worker-api/jobs/:jobId/chat/<what>`, only while the job is a
// running `chat` job, as the person who sent the message sees the workspace. No secret value
// and no worker token is ever in what they answer; log tails have anything that looks like a
// credential masked. A suggestion that creates something or changes a pipeline is checked by
// the API before it is recorded: `POST /api/worker-api/jobs/:jobId/chat/suggestions/check`
// (`ChatSuggestionCheckInput` → `ChatSuggestionCheck`), against the workspace as it is then.

/** How often the panel polls a conversation while its last answer is not over, in ms. */
export const CHAT_POLL_MS = 700;
/** The longest message a person sends, in characters. */
export const MAX_CHAT_MESSAGE_LENGTH = 20_000;
/** The longest answer kept, in characters. */
export const MAX_CHAT_ANSWER_LENGTH = 100_000;
/** The longest conversation title, in characters. */
export const MAX_CHAT_TITLE_LENGTH = 80;
/** How many suggestions one answer may carry. */
export const MAX_CHAT_SUGGESTIONS = 10;
/** How many earlier messages a new session gets as its summary when a resume fails. */
export const CHAT_SUMMARY_MESSAGES = 12;
/** The longest earlier message in that summary, in characters. */
export const CHAT_SUMMARY_MESSAGE_LENGTH = 1_200;
/** How many messages one conversation holds. */
export const MAX_CHAT_MESSAGES = 400;

/** What a message may spend and the turns it may take, by default. */
export const DEFAULT_CHAT_MAX_TURNS = 20;
export const DEFAULT_CHAT_MAX_BUDGET_USD = 0.5;
/** The bounds an Owner or an Admin may set them within. */
export const MAX_CHAT_MAX_TURNS = 100;
export const MAX_CHAT_MAX_BUDGET_USD = 10;

/** The models a conversation runs on: the middle one by default. */
export const ChatModel = z.enum(['sonnet', 'opus']);
export type ChatModel = z.infer<typeof ChatModel>;

/** The tools Claude may use while it reads the code: reading only. */
export const CHAT_CODE_TOOLS = ['Read', 'Grep', 'Glob'] as const;

/** The read-only Landed tools a chat has, as `landed mcp-tools` serves them. */
export const ChatReadTool = z.enum([
    'list_agents',
    'get_agent',
    'list_skills',
    'get_skill',
    'list_blocks',
    'get_block',
    'list_flows',
    'get_flow',
    'list_projects',
    'list_pipelines',
    'get_pipeline',
    'list_repositories',
    'list_workers',
    'list_tickets',
    'get_ticket',
    'list_inbox',
    'list_memories',
    'get_memory',
    'get_run_log',
    'get_run_log_entry',
    'get_step_context',
    'summarize_runs',
    'list_instructions',
    'list_mcp_servers',
    'list_mcp_templates',
    'get_instruction',
    'list_pages',
    'get_project_settings',
]);
export type ChatReadTool = z.infer<typeof ChatReadTool>;

/** The one tool that records a suggestion; it changes nothing. */
export const SUGGEST_CHANGE_TOOL = 'suggest_change';

/** The name `claude` knows a chat tool by: `mcp__landed__<name>`. */
export const chatToolName = (name: string): string => `mcp__${TOOLS_SERVER}__${name}`;

/** Every chat tool by its `claude` name, for `--allowedTools`. */
export const CHAT_TOOL_NAMES: readonly string[] = [
    ...ChatReadTool.options.map(chatToolName),
    // Ask AI reads Landed's tests and test environments (contracts `testing/test-tools.ts`).
    ...testToolsOf('read').map(chatToolName),
    chatToolName(SUGGEST_CHANGE_TOOL),
];

/** The pages that attach their item to a message (the chip above the input). */
export const ChatContextKind = z.enum([
    'agent',
    'skill',
    'block',
    'flow',
    'pipeline',
    'ticket',
    'inboxItem',
    'project',
]);
export type ChatContextKind = z.infer<typeof ChatContextKind>;

/**
 * The page a message was sent from: its kind, the item's id (a pipeline's is its project's)
 * and its title. Only these travel: Claude reads the item with its tools.
 */
export const ChatContext = z.object({
    kind: ChatContextKind,
    id: z.uuid(),
    title: z.string().trim().max(200),
    /**
     * A ticket's step the person asks about (from the Run tab's "Analyze with AI"): the block
     * run's id and its title. Null for every other context.
     */
    step: z
        .object({ runId: z.uuid(), title: z.string().trim().max(200) })
        .nullable()
        .default(null),
});
export type ChatContext = z.infer<typeof ChatContext>;

/** The kinds of change Claude may suggest. */
export const ChatSuggestionKind = z.enum([
    'agentInstructions',
    'skillBody',
    'addSkillToAgent',
    'ticketDescription',
    'pipelineNote',
    'pipelineChange',
    'createSkill',
    'createAgent',
    ...ProposalKind.options,
]);
export type ChatSuggestionKind = z.infer<typeof ChatSuggestionKind>;

const reason = z.string().trim().max(1_000).default('');

/**
 * Where a new skill or agent goes: the workspace library (`landed`), a workspace repository
 * (`repository`: `.claude/skills/<name>/SKILL.md` or `.claude/agents/<name>.md`, through its
 * Landed branch and a pull request), or a worker's machine (`machine`: `~/.claude/…`).
 */
export const ChatItemPlace = z.enum(['landed', 'repository', 'machine']);
export type ChatItemPlace = z.infer<typeof ChatItemPlace>;

/** The longest "when to use" of a skill Claude suggests. */
export const MAX_CHAT_SKILL_DESCRIPTION_LENGTH = 1_000;
/** How many skills a suggested agent may name. */
export const MAX_CHAT_AGENT_SKILLS = 20;

const placeFields = {
    /** Where it goes: Landed unless the person asked for a repository or a machine. */
    place: ChatItemPlace.default('landed'),
    /** `repository`: the repository's key (from list_repositories). */
    repoKey: RepositoryKey.nullable().default(null),
    /** `machine`: the worker (from list_workers); the person may pick another. */
    workerId: WorkerId.nullable().default(null),
    /** A name a later suggestion of the same answer uses for it (`new-agent-1`). */
    ref: ChatItemRef.nullable().default(null),
};

/** What Claude passes to `suggest_change`: one typed change and why, in a sentence. */
export const ChatSuggestionInput = z.discriminatedUnion('kind', [
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.agentInstructions),
        agentId: z.uuid(),
        newText: z.string().max(MAX_AGENT_INSTRUCTIONS_LENGTH),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.skillBody),
        skillId: z.uuid(),
        newText: z.string().max(MAX_SKILL_TEXT_LENGTH),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.addSkillToAgent),
        agentId: z.uuid(),
        skillId: z.uuid(),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.ticketDescription),
        ticketId: z.uuid(),
        newText: z.string().trim().max(MAX_TICKET_DESCRIPTION_LENGTH),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.pipelineNote),
        projectId: ProjectId,
        text: z.string().trim().min(1).max(4_000),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.pipelineChange),
        projectId: ProjectId,
        /** One of the project's pipelines; null for its default one. */
        pipelineId: PipelineId.nullable().default(null),
        /** What the change does, in a few words ("add a Reviewer"). */
        summary: z.string().trim().min(1).max(120),
        ops: z.array(PipelineChangeOp).min(1).max(MAX_PIPELINE_CHANGE_OPS),
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.createSkill),
        /** Its folder name, which is also its name: `owasp-check`. */
        name: SkillFolderName,
        /** When to use it: what agents pick it by. */
        description: z.string().trim().min(1).max(MAX_CHAT_SKILL_DESCRIPTION_LENGTH),
        /** SKILL.md's Markdown body, without frontmatter. */
        body: z.string().max(MAX_SKILL_TEXT_LENGTH),
        ...placeFields,
        reason,
    }),
    z.object({
        kind: z.literal(ChatSuggestionKind.enum.createAgent),
        name: AgentName,
        description: z.string().trim().max(MAX_AGENT_DESCRIPTION_LENGTH),
        model: AgentModel.default('sonnet'),
        /**
         * Its skills: a Landed skill's id or folder name, a repository skill's folder name, or
         * the `ref` of a createSkill suggestion of the same answer.
         */
        skills: z.array(z.string().trim().min(1).max(100)).max(MAX_CHAT_AGENT_SKILLS).default([]),
        instructions: z.string().max(MAX_AGENT_INSTRUCTIONS_LENGTH),
        ...placeFields,
        reason,
    }),
    ...PROPOSAL_INPUTS,
]);
export type ChatSuggestionInput = z.input<typeof ChatSuggestionInput>;

/**
 * What applying a suggestion made, as the card's done state shows it and later steps of the
 * same answer use it (a new agent's id in place of its `ref`): where it went, the Landed item's
 * id, the repository and the path, the pull request, or that a pipeline change was opened in
 * the editor (not saved yet).
 */
export const ChatAppliedResult = z.object({
    place: ChatItemPlace.nullable().default(null),
    /** A Landed skill's or agent's id. */
    itemId: z.uuid().nullable().default(null),
    /** The item's name as it was made (a skill's folder, an agent's name or file name). */
    name: z.string().max(200).nullable().default(null),
    repositoryId: z.uuid().nullable().default(null),
    workerId: WorkerId.nullable().default(null),
    /** `.claude/skills/owasp-check/SKILL.md`, `~/.claude/agents/reviewer.md`. */
    path: z.string().max(500).nullable().default(null),
    /** The pull request it went into, when one was opened. */
    prUrl: z.string().max(500).nullable().default(null),
    /** A pipeline change: opened in the editor, not saved by applying. */
    openedInEditor: z.boolean().default(false),
});
export type ChatAppliedResult = z.infer<typeof ChatAppliedResult>;

/** `POST …/suggestions/:suggestionId/applied`: what applying it made, when it made something. */
export const ChatSuggestionApplied = z.object({
    result: ChatAppliedResult.nullable().default(null),
});
export type ChatSuggestionApplied = z.infer<typeof ChatSuggestionApplied>;

/**
 * A suggestion as the answer keeps it: what Claude passed, an id, the title of the item it is
 * about (as the worker found it when Claude made it), what a ticket's card needs to reach the
 * ticket, and whether a person applied it.
 */
export const ChatSuggestion = z.intersection(
    ChatSuggestionInput,
    z.object({
        id: z.uuid(),
        title: z.string().max(300),
        /** Tickets: the project and the number its editing route takes; null otherwise. */
        projectId: ProjectId.nullable().default(null),
        number: z.number().int().positive().nullable().default(null),
        /** Add a skill: the skill's name. */
        skillName: z.string().max(200).nullable().default(null),
        /** A pipeline change: the pipeline's name and the version it was checked against. */
        pipelineName: z.string().max(200).nullable().default(null),
        baseVersion: z.number().int().min(0).nullable().default(null),
        /** Create in a repository: the repository `repoKey` names. */
        repositoryId: z.uuid().nullable().default(null),
        applied: z.boolean().default(false),
        /** A person dismissed it: its card folds away. */
        dismissed: z.boolean().default(false),
        result: ChatAppliedResult.nullable().default(null),
        /**
         * What the API worked out when Claude made it (who may apply it, a second confirm,
         * safe for auto-apply, Undo, the preview); null on suggestions from before proposals.
         */
        meta: ProposalMeta.nullable().default(null),
        /** Why its last Apply failed; null when it did not fail. */
        error: z.string().max(1_000).nullable().default(null),
        /** Applied, then put back with Undo. */
        undone: z.boolean().default(false),
        /** Applied by "Apply small safe changes without asking". */
        autoApplied: z.boolean().default(false),
        /** Applied, and Undo can put it back (the API kept what it was). */
        canUndo: z.boolean().default(false),
    }),
);
export type ChatSuggestion = z.infer<typeof ChatSuggestion>;

export const ChatRole = z.enum(['user', 'assistant']);
export type ChatRole = z.infer<typeof ChatRole>;

/**
 * Where an answer is: `queued` until the worker claims its job, `running`, then `done`,
 * `failed` (with why) or `stopped` (a person pressed Stop). A person's message is `done`.
 */
export const ChatMessageState = z.enum(['queued', 'running', 'done', 'failed', 'stopped']);
export type ChatMessageState = z.infer<typeof ChatMessageState>;

/** Whether an answer is over: the panel stops polling. */
export const isChatMessageOver = (state: ChatMessageState): boolean =>
    state !== ChatMessageState.enum.queued && state !== ChatMessageState.enum.running;

/** How many tool steps one answer keeps; the oldest go first. */
export const MAX_CHAT_STEPS = 200;

/**
 * What a tool step of an agent's answer did, for its line in the chat ("Read 3 files",
 * "Searched the web", "Opened memory x"): reading a file, searching the code (Grep, Glob),
 * the web (WebSearch, WebFetch), the memory (read, search, save), editing a file in the chat's
 * scratch folder, a command, or another tool (a block).
 */
export const ChatStepKind = z.enum([
    'read',
    'search',
    'webSearch',
    'webFetch',
    'memoryRead',
    'memorySearch',
    'memorySave',
    'edit',
    'command',
    'tool',
    /** Not a tool: a warning of the run (an MCP server that did not connect), in `label`. */
    'warning',
]);
export type ChatStepKind = z.infer<typeof ChatStepKind>;

/** One tool call of an agent's answer, as the chat shows it. */
export const ChatStep = z.object({
    kind: ChatStepKind,
    /** The tool, as `claude` names it (`Read`, `mcp__landed__read_memory`). */
    tool: z.string().max(200),
    /** What it was called on: a path, a query, a URL's host, a memory's name. */
    label: z.string().max(500),
    /** `memorySave`: whether it was saved as a draft (true) or approved (false). */
    draft: z.boolean().nullable().default(null),
    at: z.iso.datetime(),
});
export type ChatStep = z.infer<typeof ChatStep>;

/**
 * A question an agent asked in a chat (`ask_person`): the chat waits for the person, who
 * answers in the chat itself (never in the Inbox); the answer goes back to the agent.
 */
export const ChatQuestion = z.object({
    id: z.uuid(),
    text: z.string().max(20_000),
    suggestions: z.array(QuestionSuggestion).max(MAX_QUESTION_SUGGESTIONS).default([]),
    askedAt: z.iso.datetime(),
    answer: z.string().nullable().default(null),
    answeredAt: z.iso.datetime().nullable().default(null),
});
export type ChatQuestion = z.infer<typeof ChatQuestion>;

/** One message of a conversation. */
export const ChatMessage = z.object({
    id: z.uuid(),
    role: ChatRole,
    /** A person's words, or the answer so far (Markdown). */
    text: z.string(),
    state: ChatMessageState,
    /** While it runs: what Claude is doing ("Reading the pipeline"). */
    statusLine: z.string().nullable(),
    /** Ask AI's sonnet or opus; an agent chat's answer runs on the agent's model. */
    model: AgentModel,
    readCode: z.boolean(),
    context: ChatContext.nullable(),
    suggestions: z.array(ChatSuggestion),
    costUsd: z.number().min(0).nullable(),
    turns: z.number().int().min(0).nullable(),
    /** Answers: the session it ran in, which the next message resumes. */
    sessionId: z.string().nullable(),
    /** Answers: true when its session could not be resumed and a new one started. */
    newSession: z.boolean(),
    error: z.string().nullable(),
    /** Agent chats: the tools the answer used, in order. */
    steps: z.array(ChatStep).default([]),
    /** Agent chats: the question the agent asked while it answered, and the answer. */
    question: ChatQuestion.nullable().default(null),
    createdAt: z.iso.datetime(),
    finishedAt: z.iso.datetime().nullable(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** A conversation in the history list. */
export const ChatConversationSummary = z.object({
    id: z.uuid(),
    title: z.string(),
    workerId: WorkerId,
    /** What its answers cost so far, in US dollars. */
    costUsd: z.number().min(0),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type ChatConversationSummary = z.infer<typeof ChatConversationSummary>;

/** The person's conversations, the last one used first. */
export const ChatConversationList = z.object({
    conversations: z.array(ChatConversationSummary),
});
export type ChatConversationList = z.infer<typeof ChatConversationList>;

/** One conversation with its messages, oldest first. */
export const ChatConversation = ChatConversationSummary.extend({
    messages: z.array(ChatMessage),
});
export type ChatConversation = z.infer<typeof ChatConversation>;

/**
 * `POST …/chat/messages`: a message, to a conversation (or a new one when `conversationId` is
 * null), on a worker that is online. With `readCode`, Claude may read the code of the project
 * of the context (a pipeline's or a ticket's), in its primary repository's folder on that
 * worker; without such a context it is refused with `ChatNeedsProject` (422).
 */
export const SendChatMessageInput = z.object({
    conversationId: z.uuid().nullable().default(null),
    workerId: WorkerId,
    text: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
    model: ChatModel.default('sonnet'),
    readCode: z.boolean().default(false),
    context: ChatContext.nullable().default(null),
});
export type SendChatMessageInput = z.input<typeof SendChatMessageInput>;

/** What one message may take: turns, and spend in US dollars. Owners and Admins set them. */
export const ChatSettings = z.object({
    maxTurns: z.number().int().min(1).max(MAX_CHAT_MAX_TURNS),
    maxBudgetUsd: z.number().min(0.01).max(MAX_CHAT_MAX_BUDGET_USD).multipleOf(0.01),
});
export type ChatSettings = z.infer<typeof ChatSettings>;

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
    maxTurns: DEFAULT_CHAT_MAX_TURNS,
    maxBudgetUsd: DEFAULT_CHAT_MAX_BUDGET_USD,
};

/** One earlier message, for the summary a new session starts with when a resume fails. */
export const ChatSummaryLine = z.object({ role: ChatRole, text: z.string() });
export type ChatSummaryLine = z.infer<typeof ChatSummaryLine>;

/** The work of a `chat` job, as the worker gets it. */
/** An MCP server an agent chat's agent may use, as its prompt names it. */
export const ChatToolServer = z.object({
    name: z.string().max(200),
    description: z.string().max(2_000),
    /** Attached to the chat (not to its agent). */
    fromChat: z.boolean(),
    /** The tools it may call; null when the server was never tested. */
    tools: z.array(z.string().max(200)).max(300).nullable(),
});
export type ChatToolServer = z.infer<typeof ChatToolServer>;

export const ChatJobSpec = z.object({
    conversationId: z.uuid(),
    messageId: z.uuid(),
    /** The person's message. */
    text: z.string(),
    context: ChatContext.nullable(),
    model: AgentModel,
    readCode: z.boolean(),
    /** The session of the conversation's last answer; null for its first message. */
    resumeSessionId: z.string().max(200).nullable(),
    /** The conversation so far, cut short: a new session's start when the resume fails. */
    summary: z.array(ChatSummaryLine).max(CHAT_SUMMARY_MESSAGES),
    /** Ask AI's turns and spend per message; an agent chat runs by its agent spec's limits. */
    limits: z.object({
        maxTurns: z.number().int().min(1),
        maxBudgetUsd: z.number().min(0),
    }),
    /**
     * Agent chats (the job's `agent` holds the agent): whether it may edit, only in the chat's
     * scratch copy of the project's repositories on the worker (no branch, no push).
     */
    editCode: z.boolean().default(false),
    /**
     * Agent chats: the MCP servers the agent may use (its own and the chat's), by name, with
     * what they are for and the tools it may call (null when not known): its prompt lists them.
     */
    mcpServers: z.array(ChatToolServer).max(100).default([]),
    /**
     * A Conductor Planner turn: the session it plans for and why it was asked. The worker then
     * runs the Planner's prompt and adds the Conductor tools; null for Ask AI and agent chats.
     */
    conductor: z.object({ sessionId: z.uuid(), turn: ConductorTurnKind }).nullable().default(null),
});
export type ChatJobSpec = z.infer<typeof ChatJobSpec>;

/** A chat job's progress: the answer's text so far and the suggestions made so far. */
export const ChatProgress = z.object({
    text: z.string().max(MAX_CHAT_ANSWER_LENGTH),
    suggestions: z.array(ChatSuggestion).max(MAX_CHAT_SUGGESTIONS),
    /** Agent chats: the tool steps so far. */
    steps: z.array(ChatStep).max(MAX_CHAT_STEPS).default([]),
});
export type ChatProgress = z.infer<typeof ChatProgress>;

/** The output a chat job finishes with; its data is a `ChatFinish`. */
export const CHAT_DONE_OUTPUT = 'answered';

/** What a chat job finishes (or fails) with besides its cost, turns and session. */
export const ChatFinish = ChatProgress.extend({
    /** Its session could not be resumed: it started a new one with the summary. */
    newSession: z.boolean().default(false),
});
export type ChatFinish = z.infer<typeof ChatFinish>;

/** A suggestion the worker asks the API to check, with the refs earlier suggestions gave. */
export const ChatSuggestionCheckInput = z.object({
    suggestion: ChatSuggestionInput,
    /** Agents and skills earlier suggestions of the same answer create, by their ref. */
    refs: z
        .array(
            z.object({
                ref: ChatItemRef,
                kind: z.enum([
                    'skill',
                    'agent',
                    'block',
                    'flow',
                    'instruction',
                    'ticket',
                    'pipeline',
                ]),
                name: z.string().max(200),
                /** A block's or flow's outputs, so wires to them can be checked. */
                outputs: z
                    .array(
                        z.object({
                            key: z.string().max(60),
                            label: z.string().max(60),
                            fields: z.array(z.string().max(60)).max(40).default([]),
                        }),
                    )
                    .max(40)
                    .default([]),
            }),
        )
        .max(MAX_CHAT_SUGGESTIONS)
        .default([]),
    /**
     * `updateMachineItem` on the worker that runs Ask AI: the file's text as it is there now,
     * read live by the worker (not by Claude), for the card's diff. Null otherwise.
     */
    liveText: z.string().max(MAX_SKILL_TEXT_LENGTH).nullable().optional(),
});
export type ChatSuggestionCheckInput = z.infer<typeof ChatSuggestionCheckInput>;

/**
 * The API's answer: the suggestion does not fit (`error`, plain words for Claude to fix it), or
 * it does, with what the card shows (`title`, a pipeline's name and version, a repository's id)
 * and the problems the map would have after the change (`warnings`, which do not refuse it).
 */
export const ChatSuggestionCheck = z.union([
    z.object({ ok: z.literal(false), error: z.string() }),
    z.object({
        ok: z.literal(true),
        title: z.string(),
        pipelineId: PipelineId.nullable().default(null),
        pipelineName: z.string().nullable().default(null),
        baseVersion: z.number().int().min(0).nullable().default(null),
        repositoryId: z.uuid().nullable().default(null),
        warnings: z.array(z.string()).default([]),
    }),
]);
export type ChatSuggestionCheck = z.infer<typeof ChatSuggestionCheck>;

/** `list_tickets`' filter: a project (by id or key) and a status, both optional. */
export const ChatTicketsQuery = z.object({
    project: z.string().trim().max(100).optional(),
    status: z.string().trim().max(40).optional(),
});
export type ChatTicketsQuery = z.infer<typeof ChatTicketsQuery>;

/** How many run log entries `get_run_log` answers with by default, and at most. */
export const CHAT_RUN_LOG_PAGE = 100;
export const MAX_CHAT_RUN_LOG_PAGE = 300;
/** How much of one entry's text `get_run_log` shows, in characters; the rest with its entry. */
export const CHAT_RUN_LOG_TEXT_LENGTH = 2_048;
/** How much of a step's prompt `get_step_context` shows at once, in characters. */
export const CHAT_STEP_PROMPT_LENGTH = 40_000;
/** How many tickets `summarize_runs` reads at most, the latest first. */
export const MAX_CHAT_SUMMARY_TICKETS = 300;

/** What `get_run_log` keeps of a ticket's log: one kind of entry, or what went wrong. */
export const ChatRunLogFilter = z.enum(['messages', 'tools', 'events', 'errors']);
export type ChatRunLogFilter = z.infer<typeof ChatRunLogFilter>;

/** `GET …/chat/tickets/:ticket/run-log`: a page of a ticket's run log for Claude. */
export const ChatRunLogQuery = z.object({
    /** A step: its run id, or its block's title (with `#2` for its second try). */
    step: z.string().trim().max(200).optional(),
    filter: ChatRunLogFilter.optional(),
    /** Words the entries hold (case aside). */
    query: z.string().trim().max(200).optional(),
    /** The entry id to read on after (the answer's `cursor`). */
    after: z.coerce.number().int().min(0).optional(),
    limit: z.coerce.number().int().min(1).max(MAX_CHAT_RUN_LOG_PAGE).optional(),
});
export type ChatRunLogQuery = z.infer<typeof ChatRunLogQuery>;

/** `GET …/chat/run-summary`: how a project's (or every project's) blocks ran lately. */
export const ChatRunSummaryQuery = z.object({
    project: z.string().trim().max(100).optional(),
    pipeline: z.string().trim().max(100).optional(),
    /** An ISO date or date-time; 30 days back when left out. */
    since: z.string().trim().max(40).optional(),
});
export type ChatRunSummaryQuery = z.infer<typeof ChatRunSummaryQuery>;

/**
 * The codes the chat endpoints answer with besides the shared ones: `ChatConversationNotFound`
 * (404, also for another person's conversation), `ChatBusy` (409, its last answer is not over),
 * `ChatNeedsProject` (422, "look at the code" without a project), `ChatTooLong` (409, the
 * conversation holds `MAX_CHAT_MESSAGES`), and test runs' `WorkerOffline` and
 * `RepositoryNotOnWorker`.
 */
export const ChatErrorCode = z.enum([
    'ChatConversationNotFound',
    'ChatBusy',
    'ChatNeedsProject',
    'ChatTooLong',
]);
export type ChatErrorCode = z.infer<typeof ChatErrorCode>;
