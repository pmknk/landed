import type { Job } from '../../domain/job/job.aggregate';
import type { ChatConversation, ChatMessage } from '../../domain/chat/chat.aggregate';
import type { RunScope } from '../../domain/ports/run-transaction';

/**
 * Runs `work` on the answer a `chat` job writes and its conversation, and saves both; does
 * nothing for any other job (false). Runs inside the caller's transaction.
 */
export async function onChatOf(
    scope: RunScope,
    job: Job,
    work: (message: ChatMessage, conversation: ChatConversation) => void,
): Promise<boolean> {
    const chat = job.payload.chat;
    if (job.payload.kind !== 'chat' || chat === null) return false;
    const [message, conversation] = await Promise.all([
        scope.chats.getMessage(chat.messageId),
        scope.chats.getConversation(chat.conversationId),
    ]);
    // A conversation deleted while its answer ran: nothing is left to write to.
    if (message === null || conversation === null) return true;
    work(message, conversation);
    await scope.chats.saveMessage(message);
    await scope.chats.saveConversation(conversation);
    return true;
}
