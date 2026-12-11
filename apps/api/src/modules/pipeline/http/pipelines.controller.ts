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
    Put,
} from '@nestjs/common';
import {
    CreatePipeline,
    DeletePipeline,
    GetPipeline,
    ListPipelines,
    SavePickRules,
    SavePipeline,
    SetDefaultPipeline,
    UpdatePipeline,
} from '@landed/pipeline';
import {
    CreatePipelineInput,
    SavePickRulesInput,
    SavePipelineInput,
    UpdatePipelineInput,
    type Pipeline,
    type PipelineList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A project's pipelines and its pick rules, guarded like the project: every member reads them;
 * only an Owner or an Admin changes them (a Member is refused with `403`). To anyone outside
 * the workspace, or for a project it does not have, it answers 404 `ProjectNotFound`; for a
 * pipeline the project does not have, 404 `PipelineNotFound`.
 */
@Controller('workspaces/:workspaceId/projects/:projectId')
export class PipelinesController {
    constructor(
        private readonly listPipelines: ListPipelines,
        private readonly getPipeline: GetPipeline,
        private readonly createPipeline: CreatePipeline,
        private readonly updatePipeline: UpdatePipeline,
        private readonly setDefaultPipeline: SetDefaultPipeline,
        private readonly deletePipeline: DeletePipeline,
        private readonly savePipeline: SavePipeline,
        private readonly savePickRules: SavePickRules,
    ) {}

    /** The project's pipelines (the default first) and its pick rules in order. */
    @Get('pipelines')
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ): Promise<PipelineList> {
        return this.listPipelines.execute({ userId, workspaceId, projectId });
    }

    /** A new pipeline, empty or a copy of another one's map; `422` `TooManyPipelines`. */
    @Post('pipelines')
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(CreatePipelineInput)) pipeline: CreatePipelineInput,
    ): Promise<Pipeline> {
        return this.createPipeline.execute({ userId, workspaceId, projectId, pipeline });
    }

    @Get('pipelines/:pipelineId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('pipelineId') pipelineId: string,
    ): Promise<Pipeline> {
        return this.getPipeline.execute({ userId, workspaceId, projectId, pipelineId });
    }

    /** Its name, description and colour. */
    @Patch('pipelines/:pipelineId')
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('pipelineId') pipelineId: string,
        @Body(new ZodValidationPipe(UpdatePipelineInput)) details: UpdatePipelineInput,
    ): Promise<Pipeline> {
        return this.updatePipeline.execute({ userId, workspaceId, projectId, pipelineId, details });
    }

    /**
     * Saves its whole map as the next version; `409` when `version` is not the stored one,
     * `422` `InvalidPipeline` with `problems` when the map breaks the rules.
     */
    @Put('pipelines/:pipelineId/graph')
    @HttpCode(HttpStatus.OK)
    saveGraph(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('pipelineId') pipelineId: string,
        @Body(new ZodValidationPipe(SavePipelineInput)) pipeline: SavePipelineInput,
    ): Promise<Pipeline> {
        return this.savePipeline.execute({ userId, workspaceId, projectId, pipelineId, pipeline });
    }

    /** Makes it the project's default. */
    @Post('pipelines/:pipelineId/default')
    @HttpCode(HttpStatus.OK)
    makeDefault(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('pipelineId') pipelineId: string,
    ): Promise<PipelineList> {
        return this.setDefaultPipeline.execute({ userId, workspaceId, projectId, pipelineId });
    }

    /** `409` `PipelineIsDefault` for the default, `PipelineInUse` while a ticket runs on it. */
    @Delete('pipelines/:pipelineId')
    @HttpCode(HttpStatus.NO_CONTENT)
    async remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('pipelineId') pipelineId: string,
    ): Promise<void> {
        await this.deletePipeline.execute({ userId, workspaceId, projectId, pipelineId });
    }

    /** The pick rules in order; `409` on a stale version, `422` `PipelineNotFound`. */
    @Put('pipeline-rules')
    @HttpCode(HttpStatus.OK)
    saveRules(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(SavePickRulesInput)) rules: SavePickRulesInput,
    ): Promise<PipelineList> {
        return this.savePickRules.execute({ userId, workspaceId, projectId, rules });
    }
}
