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
    CreateBlock,
    DeleteBlock,
    GetBlock,
    ListBlocks,
    UpdateBlock,
    ListVersions,
    RestoreVersion,
} from '@landed/library';
import {
    CreateBlockInput,
    UpdateBlockInput,
    type Block,
    type BlockList,
    RestoreVersionInput,
    type ItemVersionList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's blocks: HTTP requests and scripts a worker runs. Every member may read them;
 * only an Owner or an Admin may create, edit or delete one (a Member is refused with `403`).
 * To anyone outside the workspace every route answers 404 `BlockNotFound`, so it does not tell
 * whether the workspace exists. No route takes a secret's value: a block only names secrets.
 */
@Controller('workspaces/:workspaceId/blocks')
export class BlocksController {
    constructor(
        private readonly listBlocks: ListBlocks,
        private readonly getBlock: GetBlock,
        private readonly createBlock: CreateBlock,
        private readonly updateBlock: UpdateBlock,
        private readonly deleteBlock: DeleteBlock,
        private readonly listVersions: ListVersions,
        private readonly restoreVersion: RestoreVersion,
    ) {}

    /** The workspace's blocks, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<BlockList> {
        return this.listBlocks.execute({ userId, workspaceId });
    }

    @Get(':blockId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('blockId') blockId: string,
    ): Promise<Block> {
        return this.getBlock.execute({ userId, workspaceId, blockId });
    }

    /** Adds a block, at version 1. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateBlockInput)) block: CreateBlockInput,
    ): Promise<Block> {
        return this.createBlock.execute({ userId, workspaceId, block });
    }

    /**
     * Saves every setting as the next version; `409` when `version` is not the stored one,
     * `422` `BlockKindChanged` for the other kind.
     */
    @Put(':blockId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('blockId') blockId: string,
        @Body(new ZodValidationPipe(UpdateBlockInput)) block: UpdateBlockInput,
    ): Promise<Block> {
        return this.updateBlock.execute({ userId, workspaceId, blockId, block });
    }

    /** Removes the block; agents that called it as a tool stop listing it. */
    @Delete(':blockId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('blockId') blockId: string,
    ): Promise<void> {
        return this.deleteBlock.execute({ userId, workspaceId, blockId });
    }

    /** Its saved versions, newest first, with who saved each and when. */
    @Get(':blockId/versions')
    versions(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('blockId') itemId: string,
    ): Promise<ItemVersionList> {
        return this.listVersions.execute({ userId, workspaceId, kind: 'block', itemId });
    }

    /**
     * Saves an earlier version's settings as the next version; `version` in the body is the
     * current one (`409` when it moved on), `404` `VersionNotFound` for a version not saved.
     */
    @Post(':blockId/versions/:version/restore')
    @HttpCode(HttpStatus.OK)
    restore(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('blockId') itemId: string,
        @Param('version', ParseIntPipe) restore: number,
        @Body(new ZodValidationPipe(RestoreVersionInput)) body: RestoreVersionInput,
    ): Promise<Block> {
        return this.restoreVersion.execute({
            userId,
            workspaceId,
            kind: 'block',
            itemId,
            restore,
            current: body.version,
        }) as Promise<Block>;
    }
}
