import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import {
    ActOnInboxItem,
    AnswerInboxItem,
    GetInboxAgentUpdate,
    GetInboxItem,
    ListInbox,
} from '@landed/run';
import {
    ActOnInboxItemInput,
    AnswerInboxItemInput,
    InboxListQuery,
    type InboxAgentUpdate,
    type InboxItem,
    type InboxList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * The workspace's Inbox, for any of its members: the open questions and stuck tickets, one
 * item, answering a question and deciding on a stuck ticket. To anyone else it answers 404
 * `InboxItemNotFound`.
 */
@Controller('workspaces/:workspaceId/inbox')
export class InboxController {
    constructor(
        private readonly listInbox: ListInbox,
        private readonly getInboxItem: GetInboxItem,
        private readonly answerInboxItem: AnswerInboxItem,
        private readonly actOnInboxItem: ActOnInboxItem,
        private readonly getAgentUpdate: GetInboxAgentUpdate,
    ) {}

    /** The open items, newest first, with how many of each type; `?type=` keeps one type. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Query(new ZodValidationPipe(InboxListQuery)) query: InboxListQuery,
    ): Promise<InboxList> {
        return this.listInbox.execute({ userId, workspaceId, type: query.type });
    }

    /** One item, open or not. */
    @Get(':itemId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('itemId') itemId: string,
    ): Promise<InboxItem> {
        return this.getInboxItem.execute({ userId, workspaceId, itemId });
    }

    /**
     * Whether answering this open agent question resumes the agent with a newer version of it
     * (`{ update: { agentName, fromVersion, toVersion } }`), else `{ update: null }`.
     */
    @Get(':itemId/agent-update')
    agentUpdate(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('itemId') itemId: string,
    ): Promise<InboxAgentUpdate> {
        return this.getAgentUpdate.execute({ userId, workspaceId, itemId });
    }

    /** Answers a question; `422` `InvalidAnswer`, `409` `InboxItemClosed`. */
    @Post(':itemId/answer')
    @HttpCode(HttpStatus.OK)
    answer(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('itemId') itemId: string,
        @Body(new ZodValidationPipe(AnswerInboxItemInput)) answer: AnswerInboxItemInput,
    ): Promise<InboxItem> {
        return this.answerInboxItem.execute({ userId, workspaceId, itemId, answer });
    }

    /** Retries, continues or stops a stuck ticket; `422` `InvalidAnswer`, `409` `InboxItemClosed`. */
    @Post(':itemId/act')
    @HttpCode(HttpStatus.OK)
    act(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('itemId') itemId: string,
        @Body(new ZodValidationPipe(ActOnInboxItemInput)) act: ActOnInboxItemInput,
    ): Promise<InboxItem> {
        return this.actOnInboxItem.execute({ userId, workspaceId, itemId, act });
    }
}
