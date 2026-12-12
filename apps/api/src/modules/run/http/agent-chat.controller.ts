import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Patch,
    Post,
} from '@nestjs/common';
import {
    AnswerAgentChatInput,
    SaveAgentChatMemoryInput,
    SendAgentChatMessageInput,
    StartAgentChatInput,
    UpdateAgentChatInput,
    type AgentChat,
    type AgentChatList,
    type SavedAgentChatMemory,
} from '@landed/contracts';
import { AgentChatUseCases } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * Chats with an agent (contracts `run/agent-chat.schema.ts`): a member's own chats, each
 * message one `chat` job with the agent on the chat's worker. Another person's chat answers
 * 404 `ChatConversationNotFound`.
 */
@Controller('workspaces/:workspaceId/agent-chats')
export class AgentChatController {
    constructor(private readonly chats: AgentChatUseCases) {}

    /** The person's chats, the last one used first, and how many wait for them. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<AgentChatList> {
        return this.chats.list({ userId, workspaceId });
    }

    /**
     * A new chat with its first message; `422` `ChatAgentNotFound`, `NoWorkerOnline`,
     * `WorkerOffline`, `RepositoryNotOnWorker`.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    start(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(StartAgentChatInput)) request: StartAgentChatInput,
    ): Promise<AgentChat> {
        return this.chats.start({ userId, workspaceId, request });
    }

    /** One chat with its messages; polled while an answer runs. */
    @Get(':chatId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
    ): Promise<AgentChat> {
        return this.chats.get({ userId, workspaceId, chatId });
    }

    /** Renames it, changes its pinned memories or its spend limit. */
    @Patch(':chatId')
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
        @Body(new ZodValidationPipe(UpdateAgentChatInput)) request: UpdateAgentChatInput,
    ): Promise<AgentChat> {
        return this.chats.update({ userId, workspaceId, chatId, request });
    }

    /** Deletes the chat (its running answer is stopped). */
    @Delete(':chatId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
    ): Promise<void> {
        return this.chats.remove({ userId, workspaceId, chatId });
    }

    /** The next message; `409` `ChatBusy`, `ChatSpendLimitReached`; `422` `WorkerOffline`. */
    @Post(':chatId/messages')
    @HttpCode(HttpStatus.OK)
    send(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
        @Body(new ZodValidationPipe(SendAgentChatMessageInput)) request: SendAgentChatMessageInput,
    ): Promise<AgentChat> {
        return this.chats.send({ userId, workspaceId, chatId, request });
    }

    /** Answers the agent's open question; `409` `ChatNotWaiting`. */
    @Post(':chatId/answer')
    @HttpCode(HttpStatus.OK)
    answer(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
        @Body(new ZodValidationPipe(AnswerAgentChatInput)) request: AnswerAgentChatInput,
    ): Promise<AgentChat> {
        return this.chats.answer({ userId, workspaceId, chatId, request });
    }

    /** Stops the answer being written. */
    @Post(':chatId/stop')
    @HttpCode(HttpStatus.OK)
    stop(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
    ): Promise<AgentChat> {
        return this.chats.stop({ userId, workspaceId, chatId });
    }

    /** "Save as memory" from an answer: approved or a draft; `409` `ChatMemoryNameTaken`. */
    @Post(':chatId/memories')
    @HttpCode(HttpStatus.CREATED)
    saveMemory(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('chatId') chatId: string,
        @Body(new ZodValidationPipe(SaveAgentChatMemoryInput)) request: SaveAgentChatMemoryInput,
    ): Promise<SavedAgentChatMemory> {
        return this.chats.saveMemory({ userId, workspaceId, chatId, request });
    }
}
