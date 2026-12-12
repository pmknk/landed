import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Put,
    Query,
} from '@nestjs/common';
import {
    AddPage,
    GetPageContent,
    GetPageFrame,
    GetPageReview,
    GetWorkerPageFolders,
    ListPages,
    ReviewPage,
    UpdatePageContent,
    UpdatePagePlacements,
} from '@landed/worker';
import {
    AddPageInput,
    ReviewPageInput,
    UpdatePageContentInput,
    UpdatePagePlacementsInput,
    type PageContent,
    type PageFrameAddress,
    type PageList,
    type PageReview,
    type PageSummary,
    type WorkerPageFolders,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../common/http/zod-validation.pipe';

/**
 * A workspace's pages, for its members: the ones they may see, adding one, where it shows, a
 * page made in Landed's content, the review of a version, and the frame's address. A worker's
 * page folders (what it allows for pages) are read here too.
 */
@Controller('workspaces/:workspaceId')
export class PagesController {
    constructor(
        private readonly listPages: ListPages,
        private readonly addPage: AddPage,
        private readonly updatePlacements: UpdatePagePlacements,
        private readonly getContent: GetPageContent,
        private readonly updateContent: UpdatePageContent,
        private readonly getReview: GetPageReview,
        private readonly reviewPage: ReviewPage,
        private readonly getFrame: GetPageFrame,
        private readonly getFolders: GetWorkerPageFolders,
    ) {}

    @Get('pages')
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<PageList> {
        return this.listPages.execute({ userId, workspaceId });
    }

    @Post('pages')
    @HttpCode(HttpStatus.CREATED)
    add(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(AddPageInput)) input: AddPageInput,
    ): Promise<PageSummary> {
        return this.addPage.execute({ userId, workspaceId, input });
    }

    @Put('pages/:pageId/placements')
    placements(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
        @Body(new ZodValidationPipe(UpdatePagePlacementsInput))
        placements: UpdatePagePlacementsInput,
    ): Promise<PageSummary> {
        return this.updatePlacements.execute({ userId, workspaceId, pageId, placements });
    }

    @Get('pages/:pageId/content')
    content(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
    ): Promise<PageContent> {
        return this.getContent.execute({ userId, workspaceId, pageId });
    }

    @Put('pages/:pageId/content')
    saveContent(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
        @Body(new ZodValidationPipe(UpdatePageContentInput)) content: UpdatePageContentInput,
    ): Promise<PageSummary> {
        return this.updateContent.execute({ userId, workspaceId, pageId, content });
    }

    @Get('pages/:pageId/review')
    review(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
    ): Promise<PageReview> {
        return this.getReview.execute({ userId, workspaceId, pageId });
    }

    @Post('pages/:pageId/review')
    @HttpCode(HttpStatus.OK)
    decide(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
        @Body(new ZodValidationPipe(ReviewPageInput)) review: ReviewPageInput,
    ): Promise<PageSummary> {
        return this.reviewPage.execute({ userId, workspaceId, pageId, review });
    }

    /** `?version=pending` for the version waiting for approval; the approved one otherwise. */
    @Get('pages/:pageId/frame')
    frame(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('pageId') pageId: string,
        @Query('version') version: string | undefined,
    ): Promise<PageFrameAddress> {
        const which = version === 'pending' ? 'pending' : 'approved';
        return this.getFrame.execute({ userId, workspaceId, pageId, which });
    }

    @Get('workers/:workerId/page-folders')
    folders(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('workerId') workerId: string,
    ): Promise<WorkerPageFolders> {
        return this.getFolders.execute({ userId, workspaceId, workerId });
    }
}
