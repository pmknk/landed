import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { RefreshSkillIndexInput, type SkillIndexRefresh } from '@landed/contracts';
import { RefreshSkillIndex } from '@landed/run';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * "Refresh" on the Skills page, for any member: reads the index of Repo and Global skills
 * again, as scans on online workers (one repository, one worker's places, or everything).
 */
@Controller('workspaces/:workspaceId/skills/index')
export class SkillIndexController {
    constructor(private readonly refreshSkillIndex: RefreshSkillIndex) {}

    /** Queues the scans; the answer names their test runs and what no worker could read. */
    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    refresh(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(RefreshSkillIndexInput)) input: RefreshSkillIndexInput,
    ): Promise<SkillIndexRefresh> {
        return this.refreshSkillIndex.execute({ userId, workspaceId, ...input });
    }
}
