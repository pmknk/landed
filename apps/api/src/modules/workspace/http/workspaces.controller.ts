import { Body, Controller, HttpCode, HttpStatus, Param, Patch, Post } from '@nestjs/common';
import { CreateWorkspace, RenameWorkspace } from '@landed/workspace';
import {
    CreateWorkspaceInput,
    RenameWorkspaceInput,
    type CreatedWorkspace,
    type RenamedWorkspace,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

@Controller('workspaces')
export class WorkspacesController {
    constructor(
        private readonly createWorkspace: CreateWorkspace,
        private readonly renameWorkspace: RenameWorkspace,
    ) {}

    /**
     * Creates a workspace for the signed-in user, who becomes its Owner. The creator is the
     * session's user, never anything in the body.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Body(new ZodValidationPipe(CreateWorkspaceInput)) input: CreateWorkspaceInput,
    ): Promise<CreatedWorkspace> {
        return this.createWorkspace.execute({ userId, name: input.name });
    }

    /**
     * Renames the workspace, for its Owner or an Admin: `200` with the workspace and the
     * caller's role. A Member is refused with `403`; anyone else with `404`, as for a workspace
     * that does not exist.
     */
    @Patch(':workspaceId')
    @HttpCode(HttpStatus.OK)
    rename(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(RenameWorkspaceInput)) input: RenameWorkspaceInput,
    ): Promise<RenamedWorkspace> {
        return this.renameWorkspace.execute({ userId, workspaceId, name: input.name });
    }
}
