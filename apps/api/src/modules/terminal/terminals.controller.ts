import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { EndTerminal, GetWorkerTerminals, OpenTerminal } from '@landed/worker';
import { OpenTerminalInput, type TerminalSession, type WorkerTerminals } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';

/**
 * Terminals on a worker's machine. Reading is for any member of the workspace (whether it is on
 * and whether they may use it, and their own open sessions); opening and ending only for the
 * person who added the worker, an Owner or an Admin (`403` `NotAllowedToUseTerminal`). The
 * bytes go through the relay's WebSockets, never through here.
 */
@Controller('workspaces/:workspaceId/workers/:workerId/terminals')
export class TerminalsController {
    constructor(
        private readonly getWorkerTerminals: GetWorkerTerminals,
        private readonly openTerminal: OpenTerminal,
        private readonly endTerminal: EndTerminal,
    ) {}

    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
    ): Promise<WorkerTerminals> {
        return this.getWorkerTerminals.execute({ userId, workspaceId, workerId });
    }

    /** Opens a terminal: the worker starts a pty in the chosen folder; answers its session. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    open(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
        @Body(new ZodValidationPipe(OpenTerminalInput)) open: OpenTerminalInput,
    ): Promise<TerminalSession> {
        return this.openTerminal.execute({ userId, workspaceId, workerId, open });
    }

    /** Ends the session: the worker kills its pty. */
    @Delete(':sessionId')
    @HttpCode(HttpStatus.NO_CONTENT)
    end(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
        @Param('sessionId') sessionId: string,
    ): Promise<void> {
        return this.endTerminal.execute({ userId, workspaceId, workerId, sessionId });
    }
}
