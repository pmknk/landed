import { z } from 'zod';
import {
    agentDefaults,
    AgentModel,
    InternetAccess,
    type AgentSettings,
} from '../library/agent.schema';
import { AgentMcpServer } from '../library/mcp-filter';
import {
    MAX_MEMORY_BODY_LENGTH,
    MAX_MEMORY_DESCRIPTION_LENGTH,
    MemoryId,
    MemoryName,
    MemoryStatus,
} from '../library/memory.schema';
import { ProjectId } from '../project/project.schema';
import { WorkerId } from '../worker/worker.schema';
import {
    ChatMessage,
    ChatRole,
    MAX_CHAT_MESSAGE_LENGTH,
    MAX_CHAT_TITLE_LENGTH,
} from './chat.schema';

// "Chats": a person talks with a Landed agent outside any pipeline (a short research, an
// explanation of code, a comparison). A chat is stored like an "Ask AI" conversation
// (`chat_conversations` with `kind = 'agent'`, its messages in `chat_messages`), and each
// message is one `chat` job on the chat's worker whose `agent` holds the agent as a pipeline
// step would get it: its skills, instructions, tools, access and internet, plus the memory
// tools. The first message starts a `claude` session; the next ones resume it. With a project
// the agent reads its repositories (the primary one is the working folder); an agent that may
// edit works in the chat's own scratch copy on the worker, never on a branch, never pushed.
// When the agent asks (`ask_person`) the chat waits for its person, who answers in the chat;
// the question never goes to the Inbox. Chats are private to their person.
//
//   GET    /api/workspaces/:workspaceId/agent-chats                      → AgentChatList
//   POST   /api/workspaces/:workspaceId/agent-chats   StartAgentChatInput → 201 AgentChat
//   GET    /api/workspaces/:workspaceId/agent-chats/:chatId              → AgentChat
//   PATCH  /api/workspaces/:workspaceId/agent-chats/:chatId  UpdateAgentChatInput → AgentChat
//   DELETE /api/workspaces/:workspaceId/agent-chats/:chatId              → 204
//   POST   …/agent-chats/:chatId/messages  SendAgentChatMessageInput     → AgentChat
//   POST   …/agent-chats/:chatId/answer    AnswerAgentChatInput          → AgentChat
//   POST   …/agent-chats/:chatId/stop                                    → AgentChat
//   POST   …/agent-chats/:chatId/memories  SaveAgentChatMemoryInput      → 201 SavedAgentChatMemory
//
// A chat may attach MCP servers of its own (`mcpServers`, the agents' shape: a library server
// or a server from workers that is enabled for agents, with an all / only / exclude filter).
// They add to its agent's servers; a server on both runs with the chat's filter. A change
// applies from the next message (the session is resumed, with the new tools). A Member may
// attach read-only tools only (`isReadOnlyMcpFilter`); anything wider needs an Owner or an
// Admin, as attaching a server to an agent does.
//
// A ticket made from a chat ("Turn into ticket", `CreateTicketInput.chatId`) links back to it,
// and the chat then shows "Ticket <KEY>".

/** How many MCP servers a chat may attach besides its agent's. */
export const MAX_CHAT_MCP_SERVERS = 10;

/** The MCP servers a chat attaches: each server once. */
export const ChatMcpServers = z
    .array(AgentMcpServer)
    .max(MAX_CHAT_MCP_SERVERS)
    .refine((servers) => new Set(servers.map(({ serverId }) => serverId)).size === servers.length, {
        params: { reason: 'duplicateServer' },
    });

/**
 * The MCP servers a chat's agent runs with: its agent's, then the chat's own; a server on both
 * runs with the chat's filter (in the agent's place).
 */
export function chatMcpServersOf(
    agentServers: readonly AgentMcpServer[],
    chatServers: readonly AgentMcpServer[],
): AgentMcpServer[] {
    const chat = new Map(chatServers.map((one) => [one.serverId, one]));
    const merged = agentServers.map((one) => chat.get(one.serverId) ?? one);
    const onAgent = new Set(agentServers.map(({ serverId }) => serverId));
    return [...merged, ...chatServers.filter(({ serverId }) => !onAgent.has(serverId))];
}

/** What a chat may spend in all, by default, when its agent names no spend limit. */
export const DEFAULT_CHAT_SPEND_LIMIT_USD = 5;
/** The most a chat's spend limit may be. */
export const MAX_CHAT_SPEND_LIMIT_USD = 200;
/** The turns one message of a chat may take when its agent has no turn limit. */
export const DEFAULT_AGENT_CHAT_TURNS = 40;
/** How many memories a chat may pin. */
export const MAX_CHAT_PINNED_MEMORIES = 20;
/** How long a list row's last message preview is, in characters. */
export const CHAT_PREVIEW_LENGTH = 160;
/** How often a chat page polls while an answer runs, in ms. */
export const AGENT_CHAT_POLL_MS = 1_000;

/**
 * The built-in "General" agent of every workspace: what a chat runs when no library agent is
 * picked. It is not stored (it cannot be deleted or broken): Sonnet, reads files, searches
 * and reads the web, no commands, no skills, no block tools.
 */
export const GENERAL_CHAT_AGENT: AgentSettings = {
    ...agentDefaults(),
    name: 'General',
    description: 'A general assistant: answers questions, reads the code and searches the web.',
    model: AgentModel.enum.sonnet,
    instructions:
        'You help a person of the team with a question: research, explain code, compare options. Answer in Markdown, short and concrete; use tables when you compare. Say where a fact comes from (a file, a page, a memory).',
    internet: InternetAccess.enum.any,
    maxTurns: DEFAULT_AGENT_CHAT_TURNS,
    maxSpendUsd: null,
    maxMinutes: null,
};

/**
 * Where a chat is, as its list and page show it: an answer is being written (`answering`),
 * the agent asked and waits for its person (`waiting`), nothing runs (`idle`), or a ticket was
 * made from it (`ticket`, when nothing runs).
 */
export const AgentChatStatus = z.enum(['answering', 'waiting', 'idle', 'ticket']);
export type AgentChatStatus = z.infer<typeof AgentChatStatus>;

/** The agent of a chat: a library agent, or the built-in General one (`id` null). */
export const AgentChatAgent = z.object({
    id: z.uuid().nullable(),
    name: z.string(),
    model: AgentModel,
});
export type AgentChatAgent = z.infer<typeof AgentChatAgent>;

/** The ticket a chat was turned into. */
export const AgentChatTicket = z.object({
    id: z.uuid(),
    projectId: ProjectId,
    key: z.string(),
    number: z.number().int().positive(),
});
export type AgentChatTicket = z.infer<typeof AgentChatTicket>;

/** One chat in the list. */
export const AgentChatSummary = z.object({
    id: z.uuid(),
    title: z.string(),
    agent: AgentChatAgent,
    /** The project whose code it reads; null for a chat without code. */
    projectId: ProjectId.nullable(),
    workerId: WorkerId,
    status: AgentChatStatus,
    ticket: AgentChatTicket.nullable(),
    /** What its answers cost so far, in US dollars. */
    costUsd: z.number().min(0),
    /** What it may cost in all; a message past it is refused. */
    spendLimitUsd: z.number().min(0),
    /** The last message, cut short, for the list's preview. */
    lastMessage: z.object({ role: ChatRole, text: z.string() }).nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
});
export type AgentChatSummary = z.infer<typeof AgentChatSummary>;

/** The person's chats, the last one used first, and how many wait for them. */
export const AgentChatList = z.object({
    chats: z.array(AgentChatSummary),
    waiting: z.number().int().min(0),
});
export type AgentChatList = z.infer<typeof AgentChatList>;

/** One chat with its messages, oldest first. */
export const AgentChat = AgentChatSummary.extend({
    /** The memories pinned on it: given to the agent in full with every message. */
    memoryIds: z.array(MemoryId),
    /** Whether its agent may edit files (in the chat's scratch copy only). */
    editCode: z.boolean(),
    /** Its worker was switched: the next message starts a new session with the text so far. */
    freshSession: z.boolean(),
    /** The MCP servers the chat attaches besides its agent's, with their filters. */
    mcpServers: z.array(AgentMcpServer).default([]),
    messages: z.array(ChatMessage),
});
export type AgentChat = z.infer<typeof AgentChat>;

const message = z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH);

/**
 * `POST …/agent-chats`: a new chat with its first message. `agentId` null runs General;
 * `projectId` null works without code. `workerId` null picks an online worker of the
 * workspace (one with every repository of the project, when there is one); the chat stays on
 * that worker, whose sessions it resumes.
 */
export const StartAgentChatInput = z.object({
    agentId: z.uuid().nullable().default(null),
    projectId: ProjectId.nullable().default(null),
    workerId: WorkerId.nullable().default(null),
    memoryIds: z.array(MemoryId).max(MAX_CHAT_PINNED_MEMORIES).default([]),
    /** MCP servers to attach besides the agent's. */
    mcpServers: ChatMcpServers.default([]),
    spendLimitUsd: z
        .number()
        .min(0.1)
        .max(MAX_CHAT_SPEND_LIMIT_USD)
        .multipleOf(0.01)
        .default(DEFAULT_CHAT_SPEND_LIMIT_USD),
    text: message,
});
export type StartAgentChatInput = z.input<typeof StartAgentChatInput>;

/** `POST …/agent-chats/:chatId/messages`: the next message; `409` `ChatBusy` while one runs. */
export const SendAgentChatMessageInput = z.object({ text: message });
export type SendAgentChatMessageInput = z.input<typeof SendAgentChatMessageInput>;

/** `POST …/agent-chats/:chatId/answer`: the person's answer to the agent's open question. */
export const AnswerAgentChatInput = z.object({ questionId: z.uuid(), text: message });
export type AnswerAgentChatInput = z.input<typeof AnswerAgentChatInput>;

/**
 * `PATCH …/agent-chats/:chatId`: a new title, the pinned memories, the attached MCP servers
 * (the whole list; from the next message), a new spend limit, or another worker ("Switch worker", `422` `WorkerOffline` when it is not online). A new worker
 * starts without the earlier `claude` session: its next message gets the conversation so far
 * as context.
 */
export const UpdateAgentChatInput = z.object({
    workerId: WorkerId.optional(),
    title: z.string().trim().min(1).max(MAX_CHAT_TITLE_LENGTH).optional(),
    memoryIds: z.array(MemoryId).max(MAX_CHAT_PINNED_MEMORIES).optional(),
    mcpServers: ChatMcpServers.optional(),
    spendLimitUsd: z.number().min(0.1).max(MAX_CHAT_SPEND_LIMIT_USD).multipleOf(0.01).optional(),
});
export type UpdateAgentChatInput = z.input<typeof UpdateAgentChatInput>;

/**
 * `POST …/agent-chats/:chatId/memories`: "Save as memory" from an answer. An Owner or an Admin
 * saves it approved; anyone else saves it approved only in a project that saves agents'
 * memories directly, else as a draft for approval. `project` needs a chat with a project.
 * A name the scope has is refused with `409` `ChatMemoryNameTaken`.
 */
export const SaveAgentChatMemoryInput = z.object({
    name: MemoryName,
    description: z.string().trim().min(1).max(MAX_MEMORY_DESCRIPTION_LENGTH),
    body: z.string().trim().min(1).max(MAX_MEMORY_BODY_LENGTH),
    scope: z.enum(['project', 'workspace']),
});
export type SaveAgentChatMemoryInput = z.input<typeof SaveAgentChatMemoryInput>;

/** The memory "Save as memory" saved, and whether it waits for approval. */
export const SavedAgentChatMemory = z.object({
    id: MemoryId,
    name: z.string(),
    status: MemoryStatus,
});
export type SavedAgentChatMemory = z.infer<typeof SavedAgentChatMemory>;

/**
 * The codes the chat endpoints answer with besides Ask AI's (`ChatConversationNotFound` for a
 * chat that is not the person's, `ChatBusy`, `ChatTooLong`) and the shared ones:
 * `ChatSpendLimitReached` (409, what it spent reached its limit), `ChatAgentNotFound` (422, its
 * agent was deleted), `ChatNotWaiting` (409, no question waits, or another one), `NoWorkerOnline`
 * (422, no worker of the workspace is online, or none has the project's repositories),
 * `ChatMemoryNameTaken` (409, "Save as memory" under a name its scope has),
 * `ChatMcpServerUnknown` (422, an MCP server the workspace does not have),
 * `ChatMcpServerNotEnabled` (409, a server from workers not enabled for agents),
 * `ChatMcpServerNeedsAdmin` (403, a Member attaching more than read-only tools).
 */
export const AgentChatErrorCode = z.enum([
    'ChatSpendLimitReached',
    'ChatAgentNotFound',
    'ChatNotWaiting',
    'NoWorkerOnline',
    'ChatMemoryNameTaken',
    'ChatMcpServerUnknown',
    'ChatMcpServerNotEnabled',
    'ChatMcpServerNeedsAdmin',
]);
export type AgentChatErrorCode = z.infer<typeof AgentChatErrorCode>;
