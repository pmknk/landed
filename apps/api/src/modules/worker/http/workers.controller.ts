import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Patch,
    Post,
} from '@nestjs/common';
import {
    CreateWorker,
    DeleteWorker,
    ListWorkers,
    ReplaceWorkerToken,
    UpdateWorker,
} from '@landed/worker';
import {
    CreateWorkerInput,
    UpdateWorkerInput,
    type IssuedWorkerToken,
    type WorkerList,
    type WorkerSummary,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's workers, for its members (any role). To anyone else every route answers 404
 * `WorkerNotFound`, so it does not tell whether the workspace exists.
 */
@Controller('workspaces/:workspaceId/workers')
export class WorkersController {
    constructor(
        private readonly listWorkers: ListWorkers,
        private readonly createWorker: CreateWorker,
        private readonly replaceWorkerToken: ReplaceWorkerToken,
        private readonly deleteWorker: DeleteWorker,
        private readonly updateWorker: UpdateWorker,
    ) {}

    /** The workspace's workers, newest first, each with its status as of now. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<WorkerList> {
        return this.listWorkers.execute({ userId, workspaceId });
    }

    /** Adds a worker; its token is in the answer once. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateWorkerInput)) input: CreateWorkerInput,
    ): Promise<IssuedWorkerToken> {
        return this.createWorker.execute({ userId, workspaceId, name: input.name });
    }

    /** Gives the worker a new token, in the answer once; the old one stops working at once. */
    @Post(':workerId/token')
    @HttpCode(HttpStatus.OK)
    replaceToken(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
    ): Promise<IssuedWorkerToken> {
        return this.replaceWorkerToken.execute({ userId, workspaceId, workerId });
    }

    /**
     * Changes the worker's settings (whether its machine's own skills are shown); only an
     * Owner, an Admin or the person who added it (`403` `NotAllowedToEditWorker`).
     */
    @Patch(':workerId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
        @Body(new ZodValidationPipe(UpdateWorkerInput)) settings: UpdateWorkerInput,
    ): Promise<WorkerSummary> {
        return this.updateWorker.execute({ userId, workspaceId, workerId, settings });
    }

    /** Removes the worker; its token stops working at once. */
    @Delete(':workerId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
    ): Promise<void> {
        return this.deleteWorker.execute({ userId, workspaceId, workerId });
    }
}
