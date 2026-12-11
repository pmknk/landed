import { Controller, Get, Param } from '@nestjs/common';
import { GetLibraryIndex } from '@landed/library';
import type { LibraryIndex } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';

/**
 * What the library knows of the places besides Landed: the changes Landed made in repositories
 * through its branches (and their pull requests). Any member reads it; anyone outside the
 * workspace gets 404 `SkillNotFound`.
 */
@Controller('workspaces/:workspaceId/library')
export class LibraryIndexController {
    constructor(private readonly getLibraryIndex: GetLibraryIndex) {}

    @Get('index')
    index(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<LibraryIndex> {
        return this.getLibraryIndex.execute({ userId, workspaceId });
    }
}
