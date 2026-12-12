import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { CreateSubTicketsAnswer } from '@landed/contracts';
import { CreateSubTickets } from '@landed/run';
import type { AuthenticatedWorker } from '@landed/worker';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * `create_sub_tickets` (contracts `run/sub-tickets.schema.ts`), for the worker that runs the
 * agent job, with the worker's token and only while the job runs. The body is checked by the
 * use case, which answers a bad one with a refusal the agent reads. Another worker's job is 404
 * `JobNotFound`; one that is over is 409 `JobOver`.
 */
@Controller('worker-api/jobs/:jobId/sub-tickets')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerSubTicketsController {
    constructor(private readonly createSubTickets: CreateSubTickets) {}

    @Post()
    @HttpCode(HttpStatus.OK)
    create(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body() request: unknown,
    ): Promise<CreateSubTicketsAnswer> {
        return this.createSubTickets.execute({ worker, jobId, request });
    }
}
