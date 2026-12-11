import { Controller, Get, Param } from '@nestjs/common';
import { ListWorkerTicketRuns } from '@landed/run';
import type { WorkerTicketRuns } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';

/**
 * The tickets pinned to a worker, for any member of its workspace: the ones going now and the
 * latest Claude Code sessions of their agent steps (the worker page's terminal).
 */
@Controller('workspaces/:workspaceId/workers/:workerId/ticket-runs')
export class WorkerTicketRunsController {
    constructor(private readonly listWorkerTicketRuns: ListWorkerTicketRuns) {}

    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
    ): Promise<WorkerTicketRuns> {
        return this.listWorkerTicketRuns.execute({ userId, workspaceId, workerId });
    }
}
