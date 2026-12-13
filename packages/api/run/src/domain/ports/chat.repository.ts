import type { ChatPersonalSettings, ChatSettings } from '@landed/contracts';
import type { ChatConversation, ChatKind, ChatMessage } from '../chat/chat.aggregate';

/** Stores "Ask AI" conversations, their messages and each workspace's limits. */
export interface ChatRepository {
    addConversation(conversation: ChatConversation): Promise<void>;
    saveConversation(conversation: ChatConversation): Promise<void>;
    getConversation(conversationId: string): Promise<ChatConversation | null>;
    /** The person's conversations of a kind (Ask AI by default), the last one used first. */
    listConversations(
        workspaceId: string,
        userId: string,
        kind?: ChatKind,
    ): Promise<readonly ChatConversation[]>;
    /** Deletes the conversation and its messages. */
    deleteConversation(conversationId: string): Promise<void>;
    /** Notes on a ticket the chat it was made from ("Turn into ticket"). */
    attachToTicket(ticketId: string, conversationId: string): Promise<void>;
    /** The chat a ticket was made from, if it still exists. */
    chatOfTicket(ticketId: string): Promise<ChatConversation | null>;

    addMessage(message: ChatMessage): Promise<void>;
    saveMessage(message: ChatMessage): Promise<void>;
    getMessage(messageId: string): Promise<ChatMessage | null>;
    /** The last message of each conversation (the answer, when made with its question). */
    lastMessages(conversationIds: readonly string[]): Promise<Map<string, ChatMessage>>;
    /** The conversation's messages, oldest first. */
    listMessages(conversationId: string): Promise<readonly ChatMessage[]>;

    /** The workspace's limits; null while an Owner or an Admin set none. */
    getSettings(workspaceId: string): Promise<ChatSettings | null>;
    saveSettings(workspaceId: string, settings: ChatSettings, now: Date): Promise<void>;

    /** A person's own Ask AI settings; null while they set none. */
    getPersonalSettings(workspaceId: string, userId: string): Promise<ChatPersonalSettings | null>;
    savePersonalSettings(
        workspaceId: string,
        userId: string,
        settings: ChatPersonalSettings,
        now: Date,
    ): Promise<void>;
}
