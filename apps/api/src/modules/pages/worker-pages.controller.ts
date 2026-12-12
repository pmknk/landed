import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ReceivePageBundle, SyncWorkerPages, type AuthenticatedWorker } from '@landed/worker';
import { WorkerPageBundle, WorkerPagesSync, type WorkerPagesSyncAnswer } from '@landed/contracts';
import { Public } from '../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../worker/http/worker-token.guard';

/**
 * What a worker tells about pages, with its token: the page folders it found (its
 * `--pages-dir` folders and its repositories' `.landed/pages/`) and the copies Landed asked for.
 */
@Controller('worker-api/pages')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerPagesController {
    constructor(
        private readonly syncPages: SyncWorkerPages,
        private readonly receiveBundle: ReceivePageBundle,
    ) {}

    @Post('sync')
    @HttpCode(HttpStatus.OK)
    sync(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerPagesSync)) sync: WorkerPagesSync,
    ): Promise<WorkerPagesSyncAnswer> {
        return this.syncPages.execute({ worker, sync });
    }

    @Post('bundle')
    @HttpCode(HttpStatus.NO_CONTENT)
    bundle(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerPageBundle)) bundle: WorkerPageBundle,
    ): Promise<void> {
        return this.receiveBundle.execute({ worker, bundle });
    }
}
