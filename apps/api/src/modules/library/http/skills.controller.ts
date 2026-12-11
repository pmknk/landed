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
    Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
    CreateSkill,
    DeleteSkill,
    GetSkill,
    ListSkills,
    UpdateSkill,
    ListVersions,
    RestoreVersion,
    GetSkillBlob,
    GetSkillIndex,
    UploadSkillBlob,
} from '@landed/library';
import {
    CreateSkillInput,
    UpdateSkillInput,
    type Skill,
    type SkillList,
    RestoreVersionInput,
    UploadSkillBlobInput,
    type ItemVersionList,
    type SkillBlobRef,
    type SkillIndex,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's skills. Every member may read them; only an Owner or an Admin may create,
 * edit or delete one (a Member is refused with `403`). To anyone outside the workspace every
 * route answers 404 `SkillNotFound`, so it does not tell whether the workspace exists.
 */
@Controller('workspaces/:workspaceId/skills')
export class SkillsController {
    constructor(
        private readonly listSkills: ListSkills,
        private readonly getSkill: GetSkill,
        private readonly createSkill: CreateSkill,
        private readonly updateSkill: UpdateSkill,
        private readonly deleteSkill: DeleteSkill,
        private readonly listVersions: ListVersions,
        private readonly restoreVersion: RestoreVersion,
        private readonly getSkillIndex: GetSkillIndex,
        private readonly uploadSkillBlob: UploadSkillBlob,
        private readonly getSkillBlob: GetSkillBlob,
    ) {}

    /** Every Repo and Global skill Landed knows of, from their last scans. */
    @Get('index')
    index(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<SkillIndex> {
        return this.getSkillIndex.execute({ userId, workspaceId });
    }

    /** Stores a binary file's bytes (base64 in the body); its SHA-256 and size answer. */
    @Post('blobs')
    @HttpCode(HttpStatus.CREATED)
    upload(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(UploadSkillBlobInput)) upload: UploadSkillBlobInput,
    ): Promise<SkillBlobRef> {
        return this.uploadSkillBlob.execute({ userId, workspaceId, upload });
    }

    /**
     * A binary file's bytes, for any member: downloaded, never shown inline by the browser
     * (an image preview reads them as a blob).
     */
    @Get('blobs/:sha256')
    async blob(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sha256') sha256: string,
        @Res() res: Response,
    ): Promise<void> {
        const bytes = await this.getSkillBlob.execute({ userId, workspaceId, sha256 });
        res.status(200)
            .type('application/octet-stream')
            .setHeader('Content-Disposition', 'attachment')
            .setHeader('Cache-Control', 'private, max-age=31536000, immutable')
            .send(Buffer.from(bytes));
    }

    /** The workspace's skills, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<SkillList> {
        return this.listSkills.execute({ userId, workspaceId });
    }

    @Get(':skillId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('skillId') skillId: string,
    ): Promise<Skill> {
        return this.getSkill.execute({ userId, workspaceId, skillId });
    }

    /** Adds a skill, at version 1; `409` `SkillFolderTaken` when another has its folder name. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateSkillInput)) skill: CreateSkillInput,
    ): Promise<Skill> {
        return this.createSkill.execute({ userId, workspaceId, skill });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':skillId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('skillId') skillId: string,
        @Body(new ZodValidationPipe(UpdateSkillInput)) skill: UpdateSkillInput,
    ): Promise<Skill> {
        return this.updateSkill.execute({ userId, workspaceId, skillId, skill });
    }

    @Delete(':skillId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('skillId') skillId: string,
    ): Promise<void> {
        return this.deleteSkill.execute({ userId, workspaceId, skillId });
    }

    /** Its saved versions, newest first, with who saved each and when. */
    @Get(':skillId/versions')
    versions(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('skillId') itemId: string,
    ): Promise<ItemVersionList> {
        return this.listVersions.execute({ userId, workspaceId, kind: 'skill', itemId });
    }

    /**
     * Saves an earlier version's settings as the next version; `version` in the body is the
     * current one (`409` when it moved on), `404` `VersionNotFound` for a version not saved.
     */
    @Post(':skillId/versions/:version/restore')
    @HttpCode(HttpStatus.OK)
    restore(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('skillId') itemId: string,
        @Param('version', ParseIntPipe) restore: number,
        @Body(new ZodValidationPipe(RestoreVersionInput)) body: RestoreVersionInput,
    ): Promise<Skill> {
        return this.restoreVersion.execute({
            userId,
            workspaceId,
            kind: 'skill',
            itemId,
            restore,
            current: body.version,
        }) as Promise<Skill>;
    }
}
