import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import type { AuthenticatedWorker } from '@landed/worker';
import type { ConductorToolAnswer } from '@landed/contracts';
import { ConductorUseCases } from '@landed/run';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

/**
 * The Conductor tools of a Planner turn (contracts `run/conductor.schema.ts`), for the worker
 * that runs its `chat` job, only while it runs: each records what the Planner found, asked or
 * proposed on its session. A refusal is a tool error the Planner reads (`isError`).
 */
@Controller('worker-api/jobs/:jobId/conductor')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerConductorController {
    constructor(private readonly conductor: ConductorUseCases) {}

    @Post(':tool')
    @HttpCode(HttpStatus.OK)
    call(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('tool') tool: string,
        @Body() args: unknown,
    ): Promise<ConductorToolAnswer> {
        return this.conductor.tool({ worker, jobId }, tool, args ?? {});
    }
}
