import { Controller, Get, Param } from '@nestjs/common';
import { ListPipelineUses } from '@landed/pipeline';
import type { PipelineUseList } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';

/**
 * Which blocks of the workspace's pipelines use which agents and library blocks, for any of
 * its members; the web app shows it as "Used in" beside the library's own data.
 */
@Controller('workspaces/:workspaceId/pipeline-uses')
export class PipelineUsesController {
    constructor(private readonly listPipelineUses: ListPipelineUses) {}

    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<PipelineUseList> {
        return this.listPipelineUses.execute({ userId, workspaceId });
    }
}
