import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Put,
    Res,
} from '@nestjs/common';
import {
    CreateTestInput,
    StartTestsRunInput,
    UpdateTestInput,
    type TestCase,
    type TestDetail,
    type TestEnvironmentEntry,
    type TestList,
    type TestRun,
    type TicketTests,
} from '@landed/contracts';
import { TestLibrary } from '@landed/testing';
import type { Response } from 'express';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { StartTestsRun } from '../start-tests-run';

/**
 * A workspace's tests (contracts `testing/test-case.schema.ts`): every member reads them and
 * accepts or rejects a ticket's test changes; an Owner or an Admin creates, edits, copies and
 * deletes them (`403` otherwise). Agents write through the worker API. To anyone outside the
 * workspace every route answers 404 `TestNotFound`.
 */
@Controller('workspaces/:workspaceId/tests')
export class TestsController {
    constructor(
        private readonly library: TestLibrary,
        private readonly startRun: StartTestsRun,
    ) {}

    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<TestList> {
        return this.library.list({ userId, workspaceId });
    }

    /** The workspace's test environments: skills with `kind: test-environment`. */
    @Get('environments')
    environments(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<{ environments: TestEnvironmentEntry[] }> {
        return this.library
            .environments({ userId, workspaceId })
            .then((environments) => ({ environments }));
    }

    @Get('tickets/:ticketId')
    ticket(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('ticketId') ticketId: string,
    ): Promise<TicketTests> {
        return this.library.ticket({ userId, workspaceId, ticketId });
    }

    @Get('images/:imageId')
    async image(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('imageId') imageId: string,
        @Res() res: Response,
    ): Promise<void> {
        const image = await this.library.image({ userId, workspaceId, imageId });
        res.set('Content-Type', image.mime);
        res.set('X-Content-Type-Options', 'nosniff');
        res.set('Cache-Control', 'private, max-age=86400');
        res.send(Buffer.from(image.data));
    }

    /** The library's "Run": the picked tests on an environment, with an agent, on a worker. */
    @Post('runs')
    run(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(StartTestsRunInput)) input: StartTestsRunInput,
    ): Promise<TestRun> {
        return this.startRun.execute({ userId, workspaceId, input });
    }

    @Post()
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateTestInput)) input: CreateTestInput,
    ): Promise<TestCase> {
        return this.library.create({ userId, workspaceId, input });
    }

    @Post('revisions/:revisionId/accept')
    @HttpCode(HttpStatus.OK)
    acceptRevision(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('revisionId') revisionId: string,
    ): Promise<TestCase> {
        return this.library.acceptRevision({ userId, workspaceId, revisionId });
    }

    @Post('revisions/:revisionId/reject')
    @HttpCode(HttpStatus.NO_CONTENT)
    rejectRevision(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('revisionId') revisionId: string,
    ): Promise<void> {
        return this.library.rejectRevision({ userId, workspaceId, revisionId });
    }

    @Post('machine/:testId/copy')
    copy(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
    ): Promise<TestCase> {
        return this.library.copyMachineTest({ userId, workspaceId, testId });
    }

    @Get(':testId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
    ): Promise<TestDetail> {
        return this.library.get({ userId, workspaceId, testId });
    }

    @Put(':testId')
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
        @Body(new ZodValidationPipe(UpdateTestInput)) input: UpdateTestInput,
    ): Promise<TestCase> {
        return this.library.update({ userId, workspaceId, testId, input });
    }

    @Delete(':testId')
    @HttpCode(HttpStatus.NO_CONTENT)
    delete(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
    ): Promise<void> {
        return this.library.delete({ userId, workspaceId, testId });
    }

    @Post(':testId/accept')
    @HttpCode(HttpStatus.OK)
    accept(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
    ): Promise<TestCase> {
        return this.library.acceptDraft({ userId, workspaceId, testId });
    }

    @Post(':testId/reject')
    @HttpCode(HttpStatus.OK)
    reject(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('testId') testId: string,
    ): Promise<TestCase> {
        return this.library.rejectDraft({ userId, workspaceId, testId });
    }
}
