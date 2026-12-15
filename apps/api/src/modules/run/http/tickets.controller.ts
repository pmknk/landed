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
    Query,
} from '@nestjs/common';
import {
    ConductorUseCases,
    ActOnTicket,
    CreateTicket,
    DeleteDraft,
    EditDraft,
    GetTicket,
    ListTickets,
    RerunStep,
    SetPinAgents,
    StartMode,
    StartTicket,
    TicketAction,
} from '@landed/run';
import {
    CreateTicketInput,
    RestartStepInput,
    RunFromStepInput,
    RunTicketPipelineInput,
    SetPinAgentsInput,
    TicketListQuery,
    UpdateTicketInput,
    type TicketDetail,
    type TicketList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { RunLogSignals } from '../run-log-signals';

/**
 * A project's tickets, for any member of its workspace: list, create (started at once, or kept
 * as a draft), read one by its number, edit, delete or start a draft, stop a ticket, run a
 * stuck one's block again, or start a finished one again. To anyone outside the workspace, or
 * for a project it does not have, it answers 404 `ProjectNotFound`.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/tickets')
export class TicketsController {
    constructor(
        private readonly listTickets: ListTickets,
        private readonly createTicket: CreateTicket,
        private readonly getTicket: GetTicket,
        private readonly actOnTicket: ActOnTicket,
        private readonly editDraft: EditDraft,
        private readonly deleteDraft: DeleteDraft,
        private readonly startTicket: StartTicket,
        private readonly setPinAgents: SetPinAgents,
        private readonly rerunStep: RerunStep,
        private readonly signals: RunLogSignals,
        private readonly conductor: ConductorUseCases,
    ) {}

    /** The project's tickets, newest first; `?status=`, `?type=` and `?label=` filter them. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Query(new ZodValidationPipe(TicketListQuery)) query: TicketListQuery,
    ): Promise<TicketList> {
        return this.listTickets.execute({ userId, workspaceId, projectId, filter: query });
    }

    /**
     * Creates a ticket and starts it at Start, or keeps it as a draft (`start: false`); `422`
     * `ProjectNeedsWorker` or `PipelineNotReady` when it cannot run, `UnknownTicketType` for a
     * type the project does not have.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    async create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(CreateTicketInput)) ticket: CreateTicketInput,
    ): Promise<TicketDetail> {
        // A ticket of a "Dynamic (Conductor)" type goes through the Planner: it is made as a
        // draft, and its Conductor session plans it (viewable in Conductor).
        const dynamic =
            ticket.start && ticket.chatId === null
                ? await this.conductor.dynamicTypeOf(
                      { userId, workspaceId },
                      projectId,
                      ticket.type,
                  )
                : null;
        if (dynamic === null) {
            return this.createTicket.execute({ userId, workspaceId, projectId, ticket });
        }
        const draft = await this.createTicket.execute({
            userId,
            workspaceId,
            projectId,
            ticket: { ...ticket, start: false },
        });
        await this.conductor.startForTicket({
            userId,
            workspaceId,
            projectId,
            number: draft.number,
        });
        return this.getTicket.execute({
            userId,
            workspaceId,
            projectId,
            number: String(draft.number),
        });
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

    /**
     * "Restart step": runs the block the ticket is at again (its job is cancelled, its Inbox
     * items closed), resuming an agent's session or in a new one, with an optional note for
     * the agent. Also on a stuck or stopped ticket. `409` `StepCannotRun` when it cannot.
     */
    @Post(':number/restart-step')
    @HttpCode(HttpStatus.OK)
    async restart(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(RestartStepInput)) body: RestartStepInput,
    ): Promise<TicketDetail> {
        const parsed = RestartStepInput.parse(body);
        const detail = await this.rerunStep.execute({
            userId,
            workspaceId,
            projectId,
            number,
            nodeId: null,
            mode: parsed.mode,
            note: parsed.note,
        });
        this.signals.notify(detail.id);
        return detail;
    }

    /**
     * "Run from this step": stops what runs now and runs the ticket again from an earlier block
     * of its run (`nodeId`), with the inputs the blocks before it give now; the later runs stay
     * as superseded and the branch is not reset. Also reopens a stuck, stopped or done ticket.
     * `409` `StepCannotRun` when the block cannot run again.
     */
    @Post(':number/run-from')
    @HttpCode(HttpStatus.OK)
    async runFrom(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(RunFromStepInput)) body: RunFromStepInput,
    ): Promise<TicketDetail> {
        const parsed = RunFromStepInput.parse(body);
        const detail = await this.rerunStep.execute({
            userId,
            workspaceId,
            projectId,
            number,
            nodeId: parsed.nodeId,
            mode: parsed.mode,
            note: parsed.note,
        });
        this.signals.notify(detail.id);
        return detail;
    }

    /** A draft's new title, description, type and labels; `409` `TicketNotDraft` otherwise. */
    @Put(':number')
    edit(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(UpdateTicketInput)) ticket: UpdateTicketInput,
    ): Promise<TicketDetail> {
        return this.editDraft.execute({ userId, workspaceId, projectId, number, ticket });
    }

    /**
     * Turns "Pin agent versions" on or off: on, its steps run the agents as its run started
     * with them; off, each new step takes the library's agent as it is then.
     */
    @Put(':number/pin-agents')
    pinAgents(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(SetPinAgentsInput)) body: SetPinAgentsInput,
    ): Promise<TicketDetail> {
        return this.setPinAgents.execute({
            userId,
            workspaceId,
            projectId,
            number,
            pinAgents: body.pinAgents,
        });
    }

    /** Deletes a draft; `409` `TicketNotDraft` otherwise. */
    @Delete(':number')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<void> {
        return this.deleteDraft.execute({ userId, workspaceId, projectId, number });
    }

    /** Starts a draft at Start with the pipeline as it is now; `409` `TicketNotDraft` otherwise. */
    @Post(':number/start')
    @HttpCode(HttpStatus.OK)
    async start(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketDetail> {
        const found = await this.getTicket.execute({ userId, workspaceId, projectId, number });
        const dynamic = await this.conductor.dynamicTypeOf(
            { userId, workspaceId },
            projectId,
            found.type,
        );
        if (dynamic !== null) {
            await this.conductor.startForTicket({
                userId,
                workspaceId,
                projectId,
                number: found.number,
            });
            return this.getTicket.execute({ userId, workspaceId, projectId, number });
        }
        return this.startTicket.execute({
            userId,
            workspaceId,
            projectId,
            number,
            mode: StartMode.Draft,
        });
    }

    /**
     * Starts a ticket that is done or stopped again, from Start with the pipeline as it is now,
     * keeping its earlier runs; `409` `TicketNotFinished` otherwise.
     */
    @Post(':number/start-again')
    @HttpCode(HttpStatus.OK)
    startAgain(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketDetail> {
        return this.startTicket.execute({
            userId,
            workspaceId,
            projectId,
            number,
            mode: StartMode.Again,
        });
    }

    /**
     * Runs one of the project's pipelines on a draft or a finished ticket, from its Start, on
     * the same branch and worktrees, keeping the run before; `409` `TicketNotFinished` while it
     * runs, `422` `UnknownPipeline` for a pipeline the project does not have.
     */
    @Post(':number/run')
    @HttpCode(HttpStatus.OK)
    runPipeline(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(RunTicketPipelineInput)) body: RunTicketPipelineInput,
    ): Promise<TicketDetail> {
        return this.startTicket.execute({
            userId,
            workspaceId,
            projectId,
            number,
            mode: StartMode.Pipeline,
            pipelineId: body.pipelineId,
        });
    }
}
