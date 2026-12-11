import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import { GetSkillBlob } from '@landed/library';
import type { AuthenticatedWorker } from '@landed/worker';
import type { Response } from 'express';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * The bytes of a binary file of a skill of the worker's own workspace, for a run's plugin or an
 * export: `GET /api/worker-api/skill-blobs/:sha256` with the worker's token. `404`
 * `SkillNotFound` for bytes the workspace does not have.
 */
@Controller('worker-api/skill-blobs')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerSkillBlobsController {
    constructor(private readonly getSkillBlob: GetSkillBlob) {}

    @Get(':sha256')
    async get(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('sha256') sha256: string,
        @Res() res: Response,
    ): Promise<void> {
        const bytes = await this.getSkillBlob.execute({
            userId: null,
            workspaceId: worker.workspaceId,
            sha256,
        });
        res.status(200).type('application/octet-stream').send(Buffer.from(bytes));
    }
}
