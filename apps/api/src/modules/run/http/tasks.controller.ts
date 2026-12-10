import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CreateTaskInput, type TicketDetail } from '@landed/contracts';
import { CreateTask } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * Tasks from the Inbox, for any member of the workspace: an agent at work on a task in a
 * project, as a one-block ticket of kind `task`.
 */
@Controller('workspaces/:workspaceId/tasks')
export class TasksController {
    constructor(private readonly createTask: CreateTask) {}

    /**
     * Starts the task at once; `404` `AgentNotFound` for an agent the workspace does not have,
     * `422` `ProjectNeedsWorker`.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateTaskInput)) task: CreateTaskInput,
    ): Promise<TicketDetail> {
        return this.createTask.execute({ userId, workspaceId, task });
    }
}
