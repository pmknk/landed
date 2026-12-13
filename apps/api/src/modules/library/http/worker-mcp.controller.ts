import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { RecordWorkerMcpReport, WorkerMcpRequestsFor } from '@landed/library';
import type { AuthenticatedWorker } from '@landed/worker';
import { WorkerMcpReport, type WorkerMcpRequests } from '@landed/contracts';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';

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
    ) {}

    @Get('requests')
    wanted(@CurrentWorker() worker: AuthenticatedWorker): Promise<WorkerMcpRequests> {
        return this.requests.execute(worker);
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
