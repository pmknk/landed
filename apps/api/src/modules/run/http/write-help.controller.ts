import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { WriteHelpInput, type WriteHelp } from '@landed/contracts';
import { WriteHelpUseCases } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * "Help me write", for any member of the workspace: Claude writes or rewrites one text field on
 * a worker that is online, as a `write` test run. The web app polls it until it is over. To
 * anyone else it answers 404 `TestRunNotFound`.
 */
@Controller('workspaces/:workspaceId/write-help')
export class WriteHelpController {
    constructor(private readonly writeHelp: WriteHelpUseCases) {}

    /** Queues the help on the worker; `422` `WorkerOffline`, `404` `WorkerNotFound`. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(WriteHelpInput)) request: WriteHelpInput,
    ): Promise<WriteHelp> {
        return this.writeHelp.create({ userId, workspaceId, request });
    }

    /** Where the help is, and once it finished, the suggested text and Claude's note. */
    @Get(':helpId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('helpId') helpId: string,
    ): Promise<WriteHelp> {
        return this.writeHelp.get({ userId, workspaceId, helpId });
    }

    /** Stops a help that is not over (its job is cancelled). */
    @Post(':helpId/cancel')
    @HttpCode(HttpStatus.OK)
    cancel(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('helpId') helpId: string,
    ): Promise<WriteHelp> {
        return this.writeHelp.cancel({ userId, workspaceId, helpId });
    }
}
