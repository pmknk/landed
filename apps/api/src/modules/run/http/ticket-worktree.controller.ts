import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { OpenTicketFolderInput, type TestRun, type TicketWorktreeAnswer } from '@landed/contracts';
import { GetTicketWorktree, OpenTicketFolder, RemoveTicketWorktree } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A ticket's folder on its worker, for any member of its workspace: where it is, "Open on the
 * machine" and "Remove worktree" (each a job on the worker that holds it, followed as a test
 * run). To anyone outside the workspace it answers 404 like the ticket endpoints.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/tickets/:number/worktree')
export class TicketWorktreeController {
    constructor(
        private readonly getTicketWorktree: GetTicketWorktree,
        private readonly removeTicketWorktree: RemoveTicketWorktree,
        private readonly openTicketFolder: OpenTicketFolder,
    ) {}

    /** The ticket's folder as its worker last reported it; `worktree: null` before any. */
    @Get()
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TicketWorktreeAnswer> {
        return this.getTicketWorktree.execute({ userId, workspaceId, projectId, number });
    }

    /**
     * Removes the ticket's folder and worktrees on its worker; the branch stays. `409`
     * `TicketBusy` while it runs, `404` `NoTicketWorktree`, `422` `WorkerOffline`.
     */
    @Post('remove')
    @HttpCode(HttpStatus.CREATED)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
    ): Promise<TestRun> {
        return this.removeTicketWorktree.execute({ userId, workspaceId, projectId, number });
    }

    /** Opens the ticket's folder (or a repository's worktree) in an app on its worker. */
    @Post('open')
    @HttpCode(HttpStatus.CREATED)
    open(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Body(new ZodValidationPipe(OpenTicketFolderInput)) open: OpenTicketFolderInput,
    ): Promise<TestRun> {
        return this.openTicketFolder.execute({ userId, workspaceId, projectId, number, open });
    }
}
