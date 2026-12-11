import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Put,
} from '@nestjs/common';
import {
    ChatSettings,
    ChatSuggestionApplied,
    SendChatMessageInput,
    type ChatConversation,
    type ChatConversationList,
    type ChatSettings as ChatSettingsValue,
} from '@landed/contracts';
import { ChatUseCases } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * "Ask AI" (contracts `run/chat.schema.ts`): a member's own conversations with Claude about the
 * workspace, each message one `chat` job on a worker that is online. Another person's
 * conversation answers 404 `ChatConversationNotFound`. The limits of a message are read by any
 * member and set by an Owner or an Admin.
 */
@Controller('workspaces/:workspaceId/chat')
export class ChatController {
    constructor(private readonly chat: ChatUseCases) {}

    /** The person's conversations, the last one used first. */
    @Get('conversations')
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<ChatConversationList> {
        return this.chat.list({ userId, workspaceId });
    }

    /** One conversation with its messages; polled while its last answer is not over. */
    @Get('conversations/:conversationId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
    ): Promise<ChatConversation> {
        return this.chat.get({ userId, workspaceId, conversationId });
    }

    /** Deletes one of the person's conversations. */
    @Delete('conversations/:conversationId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
    ): Promise<void> {
        return this.chat.remove({ userId, workspaceId, conversationId });
    }

    /**
     * Sends a message (a new conversation when it names none); `422` `WorkerOffline`,
     * `ChatNeedsProject`, `RepositoryNotOnWorker`; `409` `ChatBusy`, `ChatTooLong`.
     */
    @Post('messages')
    @HttpCode(HttpStatus.CREATED)
    send(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(SendChatMessageInput)) request: SendChatMessageInput,
    ): Promise<ChatConversation> {
        return this.chat.send({ userId, workspaceId, request });
    }

    /** Stops the answer that is not over. */
    @Post('conversations/:conversationId/stop')
    @HttpCode(HttpStatus.OK)
    stop(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
    ): Promise<ChatConversation> {
        return this.chat.stop({ userId, workspaceId, conversationId });
    }

    /**
     * Marks a suggestion applied, after the person applied it with the editing APIs, with what
     * that made (a new item's id and place, a pipeline change opened in the editor).
     */
    @Post('conversations/:conversationId/suggestions/:suggestionId/applied')
    @HttpCode(HttpStatus.OK)
    applied(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
        @Param('suggestionId') suggestionId: string,
        @Body(new ZodValidationPipe(ChatSuggestionApplied)) body: ChatSuggestionApplied,
    ): Promise<ChatConversation> {
        return this.chat.markApplied({
            userId,
            workspaceId,
            conversationId,
            suggestionId,
            result: body.result,
        });
    }

    /** Dismisses a suggestion: its card folds away. */
    @Post('conversations/:conversationId/suggestions/:suggestionId/dismissed')
    @HttpCode(HttpStatus.OK)
    dismissed(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
        @Param('suggestionId') suggestionId: string,
    ): Promise<ChatConversation> {
        return this.chat.dismiss({ userId, workspaceId, conversationId, suggestionId });
    }

    /** What one message may take: turns and spend. */
    @Get('settings')
    settings(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<ChatSettingsValue> {
        return this.chat.settings({ userId, workspaceId });
    }

    /** Sets what one message may take; `403` `NotAllowedForRole` for a Member. */
    @Put('settings')
    updateSettings(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(ChatSettings)) settings: ChatSettingsValue,
    ): Promise<ChatSettingsValue> {
        return this.chat.updateSettings({ userId, workspaceId, settings });
    }
}
