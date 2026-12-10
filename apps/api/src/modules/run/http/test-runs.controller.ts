import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CreateTestRunInput, type TestRun } from '@landed/contracts';
import { CreateTestRun, GetTestRun } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * Test runs, for any member of the workspace: a block, an agent, a skill's pick test or an MCP
 * server's tool list, run on a worker that is online, outside any ticket. The web app polls
 * one until it is over. To anyone else it answers 404 `TestRunNotFound`.
 */
@Controller('workspaces/:workspaceId/test-runs')
export class TestRunsController {
    constructor(
        private readonly createTestRun: CreateTestRun,
        private readonly getTestRun: GetTestRun,
    ) {}

    /** Queues the test on the worker; `422` `WorkerOffline`, `404` `WorkerNotFound`. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateTestRunInput)) request: CreateTestRunInput,
    ): Promise<TestRun> {
        return this.createTestRun.execute({ userId, workspaceId, request });
    }

    /** Where the test run is, with its job's log, and its result once it is over. */
    @Get(':testRunId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testRunId') testRunId: string,
    ): Promise<TestRun> {
        return this.getTestRun.execute({ userId, workspaceId, testRunId });
    }
}
