import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { CreateWaitHook, GetPipeline, RevealWaitHook, SavePipeline } from '@landed/pipeline';
import { SavePipelineInput, type Pipeline, type WaitHook } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A project's default pipeline (the editor's endpoints per pipeline are in
 * `PipelinesController`) and its Wait blocks' webhooks, guarded like the project: every member reads it; only an Owner or an
 * Admin saves it (a Member is refused with `403`). To anyone outside the workspace, or for a
 * project it does not have, it answers 404 `ProjectNotFound`.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/pipeline')
export class PipelineController {
    constructor(
        private readonly getPipeline: GetPipeline,
        private readonly savePipeline: SavePipeline,
        private readonly createWaitHook: CreateWaitHook,
        private readonly revealWaitHook: RevealWaitHook,
    ) {}

    /** The project's default pipeline; `graph: null` at version 0 while its map is not saved. */
    @Get()
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ): Promise<Pipeline> {
        return this.getPipeline.execute({ userId, workspaceId, projectId });
    }

    /**
     * Saves the whole map as the next version; `409` when `version` is not the stored one,
     * `422` `InvalidPipeline` with `problems` when the map breaks the rules.
     */
    @Put()
    @HttpCode(HttpStatus.OK)
    save(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(SavePipelineInput)) pipeline: SavePipelineInput,
    ): Promise<Pipeline> {
        return this.savePipeline.execute({
            userId,
            workspaceId,
            projectId,
            pipelineId: null,
            pipeline,
        });
    }

    /**
     * Makes a webhook for a Wait block (Owner or Admin): a new random token for its URL and the
     * secret its calls are signed with. The block keeps the token when the pipeline is saved.
     */
    @Post('wait-hooks')
    @HttpCode(HttpStatus.CREATED)
    createHook(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ): Promise<WaitHook> {
        return this.createWaitHook.execute({ userId, workspaceId, projectId });
    }

    /** A Wait block's webhook secret again (Owner or Admin); 404 `WaitHookNotFound`. */
    @Get('wait-hooks/:token')
    revealHook(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('token') token: string,
    ): Promise<WaitHook> {
        return this.revealWaitHook.execute({ userId, workspaceId, projectId, token });
    }
}
