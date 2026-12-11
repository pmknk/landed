import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseIntPipe,
    Post,
    Put,
} from '@nestjs/common';
import {
    CreateInstruction,
    DeleteInstruction,
    GetInstruction,
    ListInstructions,
    ListVersions,
    RestoreVersion,
    UpdateInstruction,
} from '@landed/library';
import {
    CreateInstructionInput,
    RestoreVersionInput,
    UpdateInstructionInput,
    type Instruction,
    type InstructionList,
    type ItemVersionList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's instructions. Every member may read them; only an Owner or an Admin may
 * create, edit or delete one (a Member is refused with `403`). To anyone outside the workspace
 * every route answers 404 `InstructionNotFound`, so it does not tell whether the workspace
 * exists.
 */
@Controller('workspaces/:workspaceId/instructions')
export class InstructionsController {
    constructor(
        private readonly listInstructions: ListInstructions,
        private readonly getInstruction: GetInstruction,
        private readonly createInstruction: CreateInstruction,
        private readonly updateInstruction: UpdateInstruction,
        private readonly deleteInstruction: DeleteInstruction,
        private readonly listVersions: ListVersions,
        private readonly restoreVersion: RestoreVersion,
    ) {}

    /** The workspace's instructions, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<InstructionList> {
        return this.listInstructions.execute({ userId, workspaceId });
    }

    @Get(':instructionId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('instructionId') instructionId: string,
    ): Promise<Instruction> {
        return this.getInstruction.execute({ userId, workspaceId, instructionId });
    }

    /** Adds an instruction, at version 1; `409` `InstructionNameTaken` when another has its name. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateInstructionInput)) instruction: CreateInstructionInput,
    ): Promise<Instruction> {
        return this.createInstruction.execute({ userId, workspaceId, instruction });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':instructionId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('instructionId') instructionId: string,
        @Body(new ZodValidationPipe(UpdateInstructionInput)) instruction: UpdateInstructionInput,
    ): Promise<Instruction> {
        return this.updateInstruction.execute({ userId, workspaceId, instructionId, instruction });
    }

    /** Removes it; agents that attached it stop attaching it. */
    @Delete(':instructionId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('instructionId') instructionId: string,
    ): Promise<void> {
        return this.deleteInstruction.execute({ userId, workspaceId, instructionId });
    }

    /** Its saved versions, newest first, with who saved each and when. */
    @Get(':instructionId/versions')
    versions(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('instructionId') itemId: string,
    ): Promise<ItemVersionList> {
        return this.listVersions.execute({ userId, workspaceId, kind: 'instruction', itemId });
    }

    /** Saves an earlier version's settings as the next version (`version`: the current one). */
    @Post(':instructionId/versions/:version/restore')
    @HttpCode(HttpStatus.OK)
    restore(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('instructionId') itemId: string,
        @Param('version', ParseIntPipe) restore: number,
        @Body(new ZodValidationPipe(RestoreVersionInput)) body: RestoreVersionInput,
    ): Promise<Instruction> {
        return this.restoreVersion.execute({
            userId,
            workspaceId,
            kind: 'instruction',
            itemId,
            restore,
            current: body.version,
        }) as Promise<Instruction>;
    }
}
