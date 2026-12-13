import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import {
    ApplyProposalsInput,
    ChatPersonalSettings,
    UndoProposalsInput,
    type ChatConversation,
} from '@landed/contracts';
import { ChatUseCases } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { ProposalsService } from '../proposals/proposals.service';

/**
 * Ask AI's proposals (contracts `run/chat-proposals.ts`), for the person whose conversation
 * holds them: apply some of an answer's proposals in order (`409`
 * `ProposalNeedsConfirmation` when one warns and `confirmed` is not set), undo applied ones,
 * and the person's own Ask AI settings (auto-apply of small, safe changes).
 */
@Controller('workspaces/:workspaceId/chat')
export class ProposalsController {
    constructor(
        private readonly proposals: ProposalsService,
        private readonly chat: ChatUseCases,
    ) {}

    @Post('conversations/:conversationId/messages/:messageId/apply')
    @HttpCode(HttpStatus.OK)
    apply(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
        @Param('messageId') messageId: string,
        @Body(new ZodValidationPipe(ApplyProposalsInput)) body: ApplyProposalsInput,
    ): Promise<ChatConversation> {
        return this.proposals.apply({ userId, workspaceId, conversationId, messageId }, body);
    }

    @Post('conversations/:conversationId/messages/:messageId/undo')
    @HttpCode(HttpStatus.OK)
    undo(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('conversationId') conversationId: string,
        @Param('messageId') messageId: string,
        @Body(new ZodValidationPipe(UndoProposalsInput)) body: UndoProposalsInput,
    ): Promise<ChatConversation> {
        return this.proposals.undo(
            { userId, workspaceId, conversationId, messageId },
            body.suggestionIds,
        );
    }

    @Get('my-settings')
    mySettings(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<ChatPersonalSettings> {
        return this.chat.personalSettings({ userId, workspaceId });
    }

    @Put('my-settings')
    saveMySettings(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(ChatPersonalSettings)) settings: ChatPersonalSettings,
    ): Promise<ChatPersonalSettings> {
        return this.chat.updatePersonalSettings({ userId, workspaceId, settings });
    }
}
