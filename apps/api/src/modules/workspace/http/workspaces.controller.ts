import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CreateWorkspace } from '@landed/workspace';
import { CreateWorkspaceInput, type CreatedWorkspace } from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

@Controller('workspaces')
export class WorkspacesController {
    constructor(private readonly createWorkspace: CreateWorkspace) {}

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
}
