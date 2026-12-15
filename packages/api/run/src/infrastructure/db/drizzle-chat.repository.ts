import {
    AgentChatAgent,
    AgentMcpServer,
    AgentChatTicket,
    AgentModel,
    ChatContext,
    ChatMessageState,
    ChatQuestion,
    ChatRole,
    ChatSettings,
    type ChatPersonalSettings,
    ChatStep,
    ChatSuggestion,
} from '@landed/contracts';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
    ChatConversation,
    ChatKind,
    ChatMessage,
    type AgentChatProps,
} from '../../domain/chat/chat.aggregate';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { RunDatabase } from './database';
import {
    chatConversations,
    chatMessages,
    chatPersonalSettings,
    chatSettings,
    tickets,
} from './schema';

type ConversationRow = typeof chatConversations.$inferSelect;
type MessageRow = typeof chatMessages.$inferSelect;

const Suggestions = z.array(ChatSuggestion);
const Steps = z.array(ChatStep);

/** A chat with an agent, as `agent_chat` holds it. */
const StoredAgentChat = z.object({
    agent: AgentChatAgent,
    projectId: z.uuid().nullable(),
    spendLimitUsd: z.number(),
    memoryIds: z.array(z.uuid()).default([]),
    editCode: z.boolean().default(false),
    mcpServers: z.array(AgentMcpServer).default([]),
    ticket: AgentChatTicket.nullable().default(null),
    freshSession: z.boolean().default(false),
});

const conversationOf = (row: ConversationRow): ChatConversation =>
    ChatConversation.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        userId: row.userId,
        title: row.title,
        workerId: row.workerId,
        costUsd: row.costUsd,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        kind:
            row.kind === ChatKind.Agent
                ? ChatKind.Agent
                : row.kind === ChatKind.Conductor
                  ? ChatKind.Conductor
                  : ChatKind.AskAi,
        agentChat: row.agentChat === null ? null : StoredAgentChat.parse(row.agentChat),
    });

const agentChatColumn = (agentChat: AgentChatProps | null) =>
    agentChat === null
        ? null
        : {
              ...agentChat,
              memoryIds: [...agentChat.memoryIds],
              mcpServers: agentChat.mcpServers.map((one) => ({ ...one, tools: [...one.tools] })),
          };

function messageOf(row: MessageRow): ChatMessage {
    return ChatMessage.restore({
        id: row.id,
        conversationId: row.conversationId,
        role: ChatRole.parse(row.role),
        text: row.text,
        state: ChatMessageState.parse(row.state),
        statusLine: row.statusLine,
        model: AgentModel.parse(row.model),
        readCode: row.readCode,
        context: row.context === null ? null : ChatContext.parse(row.context),
        suggestions: Suggestions.parse(row.suggestions),
        costUsd: row.costUsd,
        turns: row.turns,
        sessionId: row.sessionId,
        newSession: row.newSession,
        error: row.error,
        jobId: row.jobId,
        steps: Steps.parse(row.steps),
        question: row.question === null ? null : ChatQuestion.parse(row.question),
        undo: (row.undo ?? {}) as Record<string, unknown>,
        createdAt: row.createdAt,
        finishedAt: row.finishedAt,
    });
}

const messageColumns = (message: ChatMessage) => ({
    text: message.text,
    state: message.state,
    statusLine: message.statusLine,
    suggestions: [...message.suggestions],
    costUsd: message.costUsd,
    turns: message.turns,
    sessionId: message.sessionId,
    newSession: message.newSession,
    error: message.error,
    finishedAt: message.finishedAt,
    steps: [...message.steps],
    question: message.question,
    undo: { ...message.undoRecords },
});

/** Stores "Ask AI" conversations in Postgres, one statement per call. */
export class DrizzleChatRepository implements ChatRepository {
    constructor(private readonly db: RunDatabase) {}

    async addConversation(conversation: ChatConversation): Promise<void> {
        await this.db.insert(chatConversations).values({
            id: conversation.id,
            workspaceId: conversation.workspaceId,
            userId: conversation.userId,
            title: conversation.title,
            workerId: conversation.workerId,
            costUsd: conversation.costUsd,
            createdAt: conversation.createdAt,
            updatedAt: conversation.updatedAt,
            kind: conversation.kind,
            agentChat: agentChatColumn(conversation.agentChat),
        });
    }

    async saveConversation(conversation: ChatConversation): Promise<void> {
        await this.db
            .update(chatConversations)
            .set({
                title: conversation.title,
                workerId: conversation.workerId,
                costUsd: conversation.costUsd,
                updatedAt: conversation.updatedAt,
                agentChat: agentChatColumn(conversation.agentChat),
            })
            .where(eq(chatConversations.id, conversation.id));
    }

    async getConversation(conversationId: string): Promise<ChatConversation | null> {
        const [row] = await this.db
            .select()
            .from(chatConversations)
            .where(eq(chatConversations.id, conversationId))
            .limit(1);
        return row === undefined ? null : conversationOf(row);
    }

    async listConversations(
        workspaceId: string,
        userId: string,
        kind: ChatKind = ChatKind.AskAi,
    ): Promise<readonly ChatConversation[]> {
        const rows = await this.db
            .select()
            .from(chatConversations)
            .where(
                and(
                    eq(chatConversations.workspaceId, workspaceId),
                    eq(chatConversations.userId, userId),
                    eq(chatConversations.kind, kind),
                ),
            )
            .orderBy(desc(chatConversations.updatedAt))
            .limit(200);
        return rows.map(conversationOf);
    }

    async deleteConversation(conversationId: string): Promise<void> {
        await this.db.delete(chatMessages).where(eq(chatMessages.conversationId, conversationId));
        await this.db.delete(chatConversations).where(eq(chatConversations.id, conversationId));
    }

    async attachToTicket(ticketId: string, conversationId: string): Promise<void> {
        await this.db
            .update(tickets)
            .set({ chatId: conversationId })
            .where(eq(tickets.id, ticketId));
    }

    async chatOfTicket(ticketId: string): Promise<ChatConversation | null> {
        const [row] = await this.db
            .select({ conversation: chatConversations })
            .from(tickets)
            .innerJoin(chatConversations, eq(chatConversations.id, tickets.chatId))
            .where(eq(tickets.id, ticketId))
            .limit(1);
        return row === undefined ? null : conversationOf(row.conversation);
    }

    async addMessage(message: ChatMessage): Promise<void> {
        await this.db.insert(chatMessages).values({
            id: message.id,
            conversationId: message.conversationId,
            role: message.role,
            model: message.model,
            readCode: message.readCode,
            context: message.context,
            jobId: message.jobId,
            createdAt: message.createdAt,
            ...messageColumns(message),
        });
    }

    async saveMessage(message: ChatMessage): Promise<void> {
        await this.db
            .update(chatMessages)
            .set(messageColumns(message))
            .where(eq(chatMessages.id, message.id));
    }

    async getMessage(messageId: string): Promise<ChatMessage | null> {
        const [row] = await this.db
            .select()
            .from(chatMessages)
            .where(eq(chatMessages.id, messageId))
            .limit(1);
        return row === undefined ? null : messageOf(row);
    }

    async lastMessages(conversationIds: readonly string[]): Promise<Map<string, ChatMessage>> {
        const last = new Map<string, ChatMessage>();
        if (conversationIds.length === 0) return last;
        const rows = await this.db
            .selectDistinctOn([chatMessages.conversationId])
            .from(chatMessages)
            .where(inArray(chatMessages.conversationId, [...conversationIds]))
            .orderBy(
                chatMessages.conversationId,
                desc(chatMessages.createdAt),
                asc(chatMessages.role),
            );
        for (const row of rows) last.set(row.conversationId, messageOf(row));
        return last;
    }

    async listMessages(conversationId: string): Promise<readonly ChatMessage[]> {
        const rows = await this.db
            .select()
            .from(chatMessages)
            .where(eq(chatMessages.conversationId, conversationId))
            // A person's message and its answer are made at once: the person's comes first.
            .orderBy(asc(chatMessages.createdAt), desc(chatMessages.role));
        return rows.map(messageOf);
    }

    async getSettings(workspaceId: string): Promise<ChatSettings | null> {
        const [row] = await this.db
            .select()
            .from(chatSettings)
            .where(eq(chatSettings.workspaceId, workspaceId))
            .limit(1);
        return row === undefined
            ? null
            : ChatSettings.parse({ maxTurns: row.maxTurns, maxBudgetUsd: row.maxBudgetUsd });
    }

    async saveSettings(workspaceId: string, settings: ChatSettings, now: Date): Promise<void> {
        await this.db
            .insert(chatSettings)
            .values({ workspaceId, ...settings, updatedAt: now })
            .onConflictDoUpdate({
                target: chatSettings.workspaceId,
                set: { ...settings, updatedAt: now },
            });
    }

    async getPersonalSettings(
        workspaceId: string,
        userId: string,
    ): Promise<ChatPersonalSettings | null> {
        const [row] = await this.db
            .select()
            .from(chatPersonalSettings)
            .where(
                and(
                    eq(chatPersonalSettings.workspaceId, workspaceId),
                    eq(chatPersonalSettings.userId, userId),
                ),
            )
            .limit(1);
        return row === undefined ? null : { autoApplySafe: row.autoApplySafe };
    }

    async savePersonalSettings(
        workspaceId: string,
        userId: string,
        settings: ChatPersonalSettings,
        now: Date,
    ): Promise<void> {
        await this.db
            .insert(chatPersonalSettings)
            .values({ workspaceId, userId, autoApplySafe: settings.autoApplySafe, updatedAt: now })
            .onConflictDoUpdate({
                target: [chatPersonalSettings.workspaceId, chatPersonalSettings.userId],
                set: { autoApplySafe: settings.autoApplySafe, updatedAt: now },
            });
    }
}
