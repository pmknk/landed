import { Body, Controller, Get, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import { GetPipeline, SavePipeline } from '@landed/pipeline';
import { SavePipelineInput, type Pipeline } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A project's pipeline, guarded like the project: every member reads it; only an Owner or an
 * Admin saves it (a Member is refused with `403`). To anyone outside the workspace, or for a
 * project it does not have, it answers 404 `ProjectNotFound`.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/pipeline')
export class PipelineController {
    constructor(
        private readonly getPipeline: GetPipeline,
        private readonly savePipeline: SavePipeline,
    ) {}

    /** The saved pipeline; `graph: null` at version 0 while none is saved. */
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
        return this.savePipeline.execute({ userId, workspaceId, projectId, pipeline });
    }
}
