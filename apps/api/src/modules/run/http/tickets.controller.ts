import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ActOnTicket, CreateTicket, GetTicket, ListTickets, TicketAction } from '@landed/run';
import {
    CreateTicketInput,
    TicketListQuery,
    type TicketDetail,
    type TicketList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A project's tickets, for any member of its workspace: list, create (which starts it), read
 * one by its number, stop it, or run a stuck one's block again. To anyone outside the
 * workspace, or for a project it does not have, it answers 404 `ProjectNotFound`.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/tickets')
export class TicketsController {
    constructor(
        private readonly listTickets: ListTickets,
        private readonly createTicket: CreateTicket,
        private readonly getTicket: GetTicket,
        private readonly actOnTicket: ActOnTicket,
    ) {}

    /** The project's tickets, newest first; `?status=` keeps one status. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Query(new ZodValidationPipe(TicketListQuery)) query: TicketListQuery,
    ): Promise<TicketList> {
        return this.listTickets.execute({ userId, workspaceId, projectId, status: query.status });
    }

    /**
     * Creates a ticket and starts it at Start; `422` `ProjectNeedsWorker` or `PipelineNotReady`
     * when it cannot run.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(CreateTicketInput)) ticket: CreateTicketInput,
    ): Promise<TicketDetail> {
        return this.createTicket.execute({ userId, workspaceId, projectId, ticket });
    }

    /** One ticket by its number, with its timeline; 404 `TicketNotFound` otherwise. */
    @Get(':number')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketDetail> {
        return this.getTicket.execute({ userId, workspaceId, projectId, number });
    }

    /** Stops the ticket; `409` `TicketFinished` when it is done or stopped. */
    @Post(':number/stop')
    @HttpCode(HttpStatus.OK)
    stop(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketDetail> {
        return this.actOnTicket.execute({
            userId,
            workspaceId,
            projectId,
            number,
            action: TicketAction.Stop,
        });
    }

    /** Runs the stuck ticket's block again; `409` `TicketNotStuck` when it is not stuck. */
    @Post(':number/retry')
    @HttpCode(HttpStatus.OK)
    retry(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketDetail> {
        return this.actOnTicket.execute({
            userId,
            workspaceId,
            projectId,
            number,
            action: TicketAction.Retry,
        });
    }
}
