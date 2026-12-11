import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import type { AuthenticatedWorker } from '@landed/worker';
import { ChatTicketsQuery } from '@landed/contracts';
import { ChatReadModel, type ChatToolAnswer } from '@landed/run';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * The read-only Landed tools of an "Ask AI" message (contracts `run/chat.schema.ts`), for the
 * worker that runs its `chat` job: `GET` only, with the worker's token, and only while the job
 * runs. They answer what the person who sent the message may read of the job's workspace;
 * nothing here changes anything. Another worker's job, or a job of another kind, is 404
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
    ): Promise<ChatToolAnswer> {
        return this.read.getAgent({ worker, jobId }, agentId);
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
    ): Promise<ChatToolAnswer> {
        return this.read.getSkill({ worker, jobId }, skillId);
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

    /** A project's pipeline, by the project's id or key. */
    @Get('projects/:project/pipeline')
    getPipeline(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('project') project: string,
    ): Promise<ChatToolAnswer> {
        return this.read.getPipeline({ worker, jobId }, project);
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
