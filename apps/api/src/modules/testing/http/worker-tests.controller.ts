import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { WorkerMachineTestsReport, type TestToolAnswer } from '@landed/contracts';
import { RecordMachineTests, TestTools } from '@landed/testing';
import type { AuthenticatedWorker } from '@landed/worker';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * The test tools of a running job (contracts `testing/test-tools.ts`), for the worker that runs
 * it, with the worker's token: `POST worker-api/jobs/:jobId/tests/:tool` with the tool's
 * arguments. The use case checks the job's tests permission and the arguments, and answers a
 * refusal as text the agent reads. Another worker's job, or one that is over, is 404.
 */
@Controller('worker-api')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerTestsController {
    constructor(
        private readonly tools: TestTools,
        private readonly machine: RecordMachineTests,
    ) {}

    @Post('jobs/:jobId/tests/:tool')
    @HttpCode(HttpStatus.OK)
    call(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('tool') tool: string,
        @Body() args: unknown,
    ): Promise<TestToolAnswer> {
        return this.tools.call({ worker, jobId }, tool, args);
    }

    /** The worker's machine tests (`~/.landed/tests`), as it reads them now. */
    @Post('tests/machine')
    @HttpCode(HttpStatus.OK)
    machineTests(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerMachineTestsReport)) report: WorkerMachineTestsReport,
    ): Promise<{ recorded: number; skipped: string[] }> {
        return this.machine.execute({
            workspaceId: worker.workspaceId,
            workerId: worker.workerId,
            report,
        });
    }
}
