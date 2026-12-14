import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Inject,
    Post,
    Query,
    Req,
    Res,
    UseGuards,
} from '@nestjs/common';
import type { WakeBell } from '../../../common/platform/app-wake-bell';
import type { Request, Response } from 'express';
import { RecordWorkerMcpReport, WorkerMcpRequestsFor } from '@landed/library';
import type { AuthenticatedWorker } from '@landed/worker';
import {
    LONG_POLL_HEADER,
    LONG_POLL_SECONDS,
    WorkerMcpReport,
    type WorkerMcpRequests,
} from '@landed/contracts';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';
import { holdOpen } from '../../../common/http/long-poll';
import { WAKE_BELL } from '../../../common/tokens';

/**
 * A worker's Claude Code MCP config (contracts `library/worker-mcp.schema.ts`): what Landed
 * wants of it, and its report — names, scopes, transports and listed tools only, never a
 * command, URL, env value or header (the schema has no place for them).
 */
@Controller('worker-api/mcp-servers')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerMcpController {
    constructor(
        private readonly requests: WorkerMcpRequestsFor,
        private readonly recordReport: RecordWorkerMcpReport,
        @Inject(WAKE_BELL) private readonly bell: WakeBell,
    ) {}

    /**
     * What Landed wants of the worker. With `?waitSeconds=N` (up to `LONG_POLL_SECONDS`) it is
     * held open until a person asks for something (Refresh, Re-check, List tools rings the
     * bell) or the time is up, and the answer carries `LONG_POLL_HEADER`.
     */
    @Get('requests')
    async wanted(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Query('waitSeconds') waitText: string | undefined,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<WorkerMcpRequests> {
        const asked = Number(waitText ?? 0);
        const waitSeconds = Number.isFinite(asked)
            ? Math.max(0, Math.min(LONG_POLL_SECONDS, Math.floor(asked)))
            : 0;
        if (waitSeconds === 0) return this.requests.execute(worker);
        let last: WorkerMcpRequests | null = null;
        await holdOpen(req, res, this.bell, 'mcp', waitSeconds, async () => {
            last = await this.requests.execute(worker);
            return last.rescan || last.listTools.length > 0 ? last : null;
        });
        res.setHeader(LONG_POLL_HEADER, '1');
        return last ?? this.requests.execute(worker);
    }

    @Post('report')
    @HttpCode(HttpStatus.NO_CONTENT)
    report(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerMcpReport)) report: WorkerMcpReport,
    ): Promise<void> {
        return this.recordReport.execute({ ...worker, report });
    }
}
