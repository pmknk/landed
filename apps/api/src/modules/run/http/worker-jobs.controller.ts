import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Param,
    Post,
    Req,
    Res,
    UseGuards,
} from '@nestjs/common';
import type { WakeBell } from '../../../common/platform/app-wake-bell';
import type { AuthenticatedWorker } from '@landed/worker';
import {
    AskQuestion,
    ClaimJob,
    FailJob,
    FinishJob,
    GetJobState,
    HeartbeatJob,
    ReportJobProgress,
    StartChildRun,
} from '@landed/run';
import {
    ClaimJobInput,
    LONG_POLL_HEADER,
    JobFailInput,
    JobFinishInput,
    JobProgressInput,
    JobQuestionInput,
    StartChildRunInput,
    type ChildRunStarted,
    type JobFinishAnswer,
    type JobQuestionAnswer,
    type WorkerJob,
    type WorkerJobState,
} from '@landed/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';
import { WAKE_BELL } from '../../../common/tokens';
import { holdOpen } from '../../../common/http/long-poll';

/**
 * The worker job protocol (contracts `run/job.schema.ts`): a worker claims its next job,
 * reports on it and finishes it. No session: `@Public()` for the session guard and the
 * worker's token as a bearer token (`WorkerTokenGuard`), as the other worker routes. A job of
 * another worker answers 404 `JobNotFound`.
 */
@Controller('worker-api/jobs')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerJobsController {
    constructor(
        private readonly claimJob: ClaimJob,
        private readonly getJobState: GetJobState,
        private readonly heartbeatJob: HeartbeatJob,
        private readonly reportJobProgress: ReportJobProgress,
        private readonly askQuestion: AskQuestion,
        private readonly finishJob: FinishJob,
        private readonly failJob: FailJob,
        private readonly startChildRun: StartChildRun,
        @Inject(WAKE_BELL) private readonly bell: WakeBell,
    ) {}

    /**
     * The worker's next job, now running; `204` when it has none. With `childRunId`, only that
     * child run's jobs; with `lightOnly`, only light jobs. With `waitSeconds`, the claim is held
     * open until a job is queued for the workspace (the wake bell, read again every few seconds
     * for jobs that only become claimable with time) or the time is up, and the answer carries
     * `LONG_POLL_HEADER`.
     */
    @Post('claim')
    async claim(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(ClaimJobInput)) body: ClaimJobInput,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<WorkerJob | undefined> {
        const attempt = () =>
            this.claimJob.execute({
                worker,
                childRunId: body.childRunId,
                lightOnly: body.lightOnly,
            });
        const waitSeconds = body.childRunId === undefined ? (body.waitSeconds ?? 0) : 0;
        const job =
            waitSeconds > 0
                ? await holdOpen(
                      req,
                      res,
                      this.bell,
                      `jobs:${worker.workspaceId}`,
                      waitSeconds,
                      attempt,
                  )
                : await attempt();
        if (waitSeconds > 0) res.setHeader(LONG_POLL_HEADER, '1');
        if (job === null) {
            res.status(HttpStatus.NO_CONTENT);
            return undefined;
        }
        res.status(HttpStatus.OK);
        return job;
    }

    /** Where the job is, and the answer to its question once a person gave it. */
    @Get(':jobId')
    state(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<WorkerJobState> {
        return this.getJobState.execute({ worker, jobId });
    }

    /** The worker is still at it; the answer says whether the job was stopped. */
    @Post(':jobId/heartbeat')
    @HttpCode(HttpStatus.OK)
    heartbeat(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<WorkerJobState> {
        return this.heartbeatJob.execute({ worker, jobId });
    }

    /** Log lines (secret values masked by the worker) and a status line. */
    @Post(':jobId/progress')
    @HttpCode(HttpStatus.NO_CONTENT)
    progress(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(JobProgressInput)) progress: JobProgressInput,
    ): Promise<void> {
        return this.reportJobProgress.execute({ worker, jobId, progress });
    }

    /** The agent asks a person; the job waits for the answer. */
    @Post(':jobId/questions')
    @HttpCode(HttpStatus.CREATED)
    question(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(JobQuestionInput)) question: JobQuestionInput,
    ): Promise<JobQuestionAnswer> {
        return this.askQuestion.execute({ worker, jobId, question });
    }

    /** The job finished with an output; the answer says whether it was accepted. */
    @Post(':jobId/finish')
    @HttpCode(HttpStatus.OK)
    finish(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(JobFinishInput)) finish: JobFinishInput,
    ): Promise<JobFinishAnswer> {
        return this.finishJob.execute({ worker, jobId, finish });
    }

    /** The job could not run. */
    @Post(':jobId/fail')
    @HttpCode(HttpStatus.NO_CONTENT)
    fail(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(JobFailInput)) failure: JobFailInput,
    ): Promise<void> {
        return this.failJob.execute({ worker, jobId, failure });
    }

    /** The job's agent called a sub-pipeline as a tool: it starts as a child run. */
    @Post(':jobId/child-runs')
    @HttpCode(HttpStatus.CREATED)
    childRun(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(StartChildRunInput)) child: StartChildRunInput,
    ): Promise<ChildRunStarted> {
        return this.startChildRun.execute({ worker, jobId, child });
    }
}
