import type { ChatSettings } from '@landed/contracts';
import type { ChatConversation, ChatMessage } from '../chat/chat.aggregate';

/** Stores "Ask AI" conversations, their messages and each workspace's limits. */
export interface ChatRepository {
    addConversation(conversation: ChatConversation): Promise<void>;
    saveConversation(conversation: ChatConversation): Promise<void>;
    getConversation(conversationId: string): Promise<ChatConversation | null>;
    /** The person's conversations in the workspace, the last one used first. */
    listConversations(workspaceId: string, userId: string): Promise<readonly ChatConversation[]>;
    /** Deletes the conversation and its messages. */
    deleteConversation(conversationId: string): Promise<void>;

    addMessage(message: ChatMessage): Promise<void>;
    saveMessage(message: ChatMessage): Promise<void>;
    getMessage(messageId: string): Promise<ChatMessage | null>;
    /** The conversation's messages, oldest first. */
    listMessages(conversationId: string): Promise<readonly ChatMessage[]>;

    /** The workspace's limits; null while an Owner or an Admin set none. */
    getSettings(workspaceId: string): Promise<ChatSettings | null>;
    saveSettings(workspaceId: string, settings: ChatSettings, now: Date): Promise<void>;
}
