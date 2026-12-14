import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Query,
    UseGuards,
} from '@nestjs/common';
import type { AuthenticatedWorker } from '@landed/worker';
import {
    ChatRunLogQuery,
    ChatRunSummaryQuery,
    ChatSuggestionCheckInput,
    ChatTicketsQuery,
    type ChatSuggestionCheck,
} from '@landed/contracts';
import { ChatReadModel, type ChatToolAnswer } from '@landed/run';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * The read-only Landed tools of an "Ask AI" message (contracts `run/chat.schema.ts`), for the
 * worker that runs its `chat` job: `GET` only, with the worker's token, and only while the job
 * runs. They answer what the person who sent the message may read of the job's workspace;
 * nothing here changes anything (`suggestions/check` only checks a suggestion before the worker
 * records it). Another worker's job, or a job of another kind, is 404
 * `JobNotFound`; one that is over is 409 `JobOver`.
 */
@Controller('worker-api/jobs/:jobId/chat')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerChatController {
    constructor(private readonly read: ChatReadModel) {}

    @Get('agents')
    listAgents(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listAgents({ worker, jobId });
    }

    @Get('agents/:agentId')
    getAgent(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('agentId') agentId: string,
        @Query('place') place?: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getAgent({ worker, jobId }, agentId, place);
    }

    @Get('skills')
    listSkills(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listSkills({ worker, jobId });
    }

    @Get('skills/:skillId')
    getSkill(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('skillId') skillId: string,
        @Query('place') place?: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getSkill({ worker, jobId }, skillId, place);
    }

    @Get('blocks')
    listBlocks(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listBlocks({ worker, jobId }, false);
    }

    @Get('blocks/:blockId')
    getBlock(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('blockId') blockId: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getBlock({ worker, jobId }, blockId, false);
    }

    @Get('flows')
    listFlows(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listBlocks({ worker, jobId }, true);
    }

    @Get('flows/:flowId')
    getFlow(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('flowId') flowId: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getBlock({ worker, jobId }, flowId, true);
    }

    @Get('projects')
    listProjects(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listProjects({ worker, jobId });
    }

    /** A project's pipelines, by the project's id or key. */
    @Get('projects/:project/pipelines')
    listPipelines(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('project') project: string,
    ): Promise<ChatToolAnswer> {
        return this.read.listPipelines({ worker, jobId }, project);
    }

    /** A project's pipeline, by the project's id or key; `?pipeline=` id or name, else its default. */
    @Get('projects/:project/pipeline')
    getPipeline(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('project') project: string,
        @Query('pipeline') pipeline?: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getPipeline(
            { worker, jobId },
            project,
            typeof pipeline === 'string' ? pipeline.slice(0, 100) : undefined,
        );
    }

    @Get('memories')
    listMemories(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listMemories({ worker, jobId });
    }

    /** One memory with its text, by id or name. */
    @Get('memories/:memory')
    getMemory(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('memory') memory: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getMemory({ worker, jobId }, memory.slice(0, 100));
    }

    @Get('repositories')
    listRepositories(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listRepositories({ worker, jobId });
    }

    @Get('workers')
    listWorkers(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listWorkers({ worker, jobId });
    }

    /** Checks a suggestion against the workspace as it is now, before the worker records it. */
    @Post('suggestions/check')
    @HttpCode(HttpStatus.OK)
    checkSuggestion(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(ChatSuggestionCheckInput)) body: ChatSuggestionCheckInput,
    ): Promise<ChatSuggestionCheck> {
        return this.read.checkSuggestion({ worker, jobId }, body);
    }

    /** Tickets, newest first: of one project (`?project=` id or key) and one `?status=`. */
    @Get('tickets')
    listTickets(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Query(new ZodValidationPipe(ChatTicketsQuery)) query: ChatTicketsQuery,
    ): Promise<ChatToolAnswer> {
        return this.read.listTickets({ worker, jobId }, query);
    }

    /** A ticket by id or key (`WEB-12`), with its timeline and log tails (credentials masked). */
    @Get('tickets/:ticket')
    getTicket(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('ticket') ticket: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getTicket({ worker, jobId }, ticket);
    }

    /** A page of a ticket's run log, texts cut short (`?step=&filter=&query=&after=&limit=`). */
    @Get('tickets/:ticket/run-log')
    getRunLog(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('ticket') ticket: string,
        @Query(new ZodValidationPipe(ChatRunLogQuery)) query: ChatRunLogQuery,
    ): Promise<ChatToolAnswer> {
        return this.read.getRunLog({ worker, jobId }, ticket.slice(0, 100), query);
    }

    /** One entry of a ticket's run log, whole. */
    @Get('tickets/:ticket/run-log/entries/:entryId')
    getRunLogEntry(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('ticket') ticket: string,
        @Param('entryId') entryId: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getRunLogEntry({ worker, jobId }, ticket.slice(0, 100), entryId);
    }

    /** What a step of a ticket started with: inputs (secrets by name), prompt (`?offset=`). */
    @Get('tickets/:ticket/steps/:step/context')
    getStepContext(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('ticket') ticket: string,
        @Param('step') step: string,
        @Query('offset') offset?: string,
    ): Promise<ChatToolAnswer> {
        const from = Number(offset ?? 0);
        return this.read.getStepContext(
            { worker, jobId },
            ticket.slice(0, 100),
            step.slice(0, 200),
            Number.isSafeInteger(from) && from > 0 ? from : 0,
        );
    }

    /** How the blocks ran lately (`?project=&pipeline=&since=`), worked out from the tickets. */
    @Get('run-summary')
    summarizeRuns(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Query(new ZodValidationPipe(ChatRunSummaryQuery)) query: ChatRunSummaryQuery,
    ): Promise<ChatToolAnswer> {
        return this.read.summarizeRuns({ worker, jobId }, query);
    }

    @Get('inbox')
    listInbox(@CurrentWorker() worker: AuthenticatedWorker, @Param('jobId') jobId: string) {
        return this.read.listInbox({ worker, jobId });
    }

    @Get('inbox/:itemId')
    getInboxItem(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('itemId') itemId: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getInboxItem({ worker, jobId }, itemId);
    }
}
