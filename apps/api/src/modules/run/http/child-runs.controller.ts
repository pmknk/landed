import { Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { ChildRunState } from '@landed/contracts';
import { GetChildRun, StopChildRun } from '@landed/run';
import type { AuthenticatedWorker } from '@landed/worker';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * A worker's child runs (a sub-pipeline an agent called as a tool): where one is, and stopping
 * it when the agent gave up waiting. Another worker's answers 404 `ChildRunNotFound`.
 */
@Controller('worker-api/child-runs')
@Public()
@UseGuards(WorkerTokenGuard)
export class ChildRunsController {
    constructor(
        private readonly getChildRun: GetChildRun,
        private readonly stopChildRun: StopChildRun,
    ) {}

    /** Running, or over with the sub-pipeline's output or why it failed. */
    @Get(':childRunId')
    state(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('childRunId') childRunId: string,
    ): Promise<ChildRunState> {
        return this.getChildRun.execute({ worker, childRunId });
    }

    /** Stops it; its jobs are cancelled. */
    @Post(':childRunId/stop')
    @HttpCode(HttpStatus.OK)
    stop(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('childRunId') childRunId: string,
    ): Promise<ChildRunState> {
        return this.stopChildRun.execute({ worker, childRunId });
    }
}
