import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { AuthenticatedWorker } from '@landed/worker';
import { ReportRunLog } from '@landed/run';
import { RunLogReport } from '@landed/contracts';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';
import { RunLogSignals } from '../run-log-signals';

/**
 * A job's run log, as its worker records it (contracts `run/run-log.schema.ts`): entries in
 * batches, secret values masked on the worker, and once what the job started with. Worker token
 * only; a job of another worker answers 404 `JobNotFound`.
 */
@Controller('worker-api/jobs')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerRunLogController {
    constructor(
        private readonly reportRunLog: ReportRunLog,
        private readonly signals: RunLogSignals,
    ) {}

    @Post(':jobId/run-log')
    @HttpCode(HttpStatus.NO_CONTENT)
    async report(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(RunLogReport)) report: RunLogReport,
    ): Promise<void> {
        const { ticketId, added } = await this.reportRunLog.execute({ worker, jobId, report });
        if (added > 0) this.signals.notify(ticketId);
    }
}
