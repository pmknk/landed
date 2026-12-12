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
import { JobMemorySaveInput, type JobMemoryAnswer, type JobMemoryContext } from '@landed/contracts';
import { JobMemoryTools } from '@landed/run';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/** A query text as the tools take it: one line, at most 200 characters. */
const textOf = (value: unknown): string =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 200) : '';

/**
 * An agent job's memory (contracts `library/memory.schema.ts`), for the worker that runs it,
 * with the worker's token and only while the job runs: what it starts with, `read_memory`,
 * `search_memory` and `save_memory`. Another worker's job, or a job of another kind, is 404
 * `JobNotFound`; one that is over is 409 `JobOver`.
 */
@Controller('worker-api/jobs/:jobId/memory')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerMemoryController {
    constructor(private readonly tools: JobMemoryTools) {}

    @Get()
    context(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<JobMemoryContext> {
        return this.tools.context({ worker, jobId });
    }

    @Get('read')
    read(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Query('name') name?: string,
    ): Promise<JobMemoryAnswer> {
        return this.tools.read({ worker, jobId }, textOf(name));
    }

    @Get('search')
    search(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Query('query') query?: string,
    ): Promise<JobMemoryAnswer> {
        return this.tools.search({ worker, jobId }, textOf(query));
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    save(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body(new ZodValidationPipe(JobMemorySaveInput)) input: JobMemorySaveInput,
    ): Promise<JobMemoryAnswer> {
        return this.tools.save({ worker, jobId }, input);
    }
}
