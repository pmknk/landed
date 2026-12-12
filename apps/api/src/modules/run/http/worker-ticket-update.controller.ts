import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { UpdateTicketToolAnswer } from '@landed/contracts';
import { UpdateTicketByAgent } from '@landed/run';
import type { AuthenticatedWorker } from '@landed/worker';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * `update_ticket` (contracts `run/ticket-update.schema.ts`), for the worker that runs the agent
 * job, with the worker's token and only while the job runs; it changes only the job's own
 * ticket. The body is checked by the use case, which answers a bad one with a refusal the
 * agent reads. Another worker's job is 404 `JobNotFound`; one that is over is 409 `JobOver`.
 */
@Controller('worker-api/jobs/:jobId/ticket')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerTicketUpdateController {
    constructor(private readonly updateTicket: UpdateTicketByAgent) {}

    @Post()
    @HttpCode(HttpStatus.OK)
    update(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body() request: unknown,
    ): Promise<UpdateTicketToolAnswer> {
        return this.updateTicket.execute({ worker, jobId, request });
    }
}
