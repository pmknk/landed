import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Put,
} from '@nestjs/common';
import {
    CreateRepository,
    DeleteRepository,
    GetRepository,
    ListRepositories,
    UpdateRepository,
} from '@landed/project';
import {
    CreateRepositoryInput,
    UpdateRepositoryInput,
    type Repository,
    type RepositoryList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's repositories, each with what uses it. Every member may read them; only an
 * Owner or an Admin may create, edit or delete one (a Member is refused with `403`). To anyone
 * outside the workspace every route answers 404 `RepositoryNotFound`.
 */
@Controller('workspaces/:workspaceId/repositories')
export class RepositoriesController {
    constructor(
        private readonly listRepositories: ListRepositories,
        private readonly getRepository: GetRepository,
        private readonly createRepository: CreateRepository,
        private readonly updateRepository: UpdateRepository,
        private readonly deleteRepository: DeleteRepository,
    ) {}

    /** The workspace's repositories, by key. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<RepositoryList> {
        return this.listRepositories.execute({ userId, workspaceId });
    }

    @Get(':repositoryId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('repositoryId') repositoryId: string,
    ): Promise<Repository> {
        return this.getRepository.execute({ userId, workspaceId, repositoryId });
    }

    /**
     * Adds a repository, at version 1; `409` `RepositoryKeyTaken` when another has its key,
     * `422` `UnknownWorker` for a location on a worker the workspace does not have.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateRepositoryInput)) repository: CreateRepositoryInput,
    ): Promise<Repository> {
        return this.createRepository.execute({ userId, workspaceId, repository });
    }

    /**
     * Saves every setting as the next version; `409` when `version` is not the stored one, and
     * `409` `RepositoryInUse` with `uses` for a new key while blocks name the old one.
     */
    @Put(':repositoryId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('repositoryId') repositoryId: string,
        @Body(new ZodValidationPipe(UpdateRepositoryInput)) repository: UpdateRepositoryInput,
    ): Promise<Repository> {
        return this.updateRepository.execute({ userId, workspaceId, repositoryId, repository });
    }

    /** Removes it; `409` `RepositoryInUse` with `uses` while projects or blocks use it. */
    @Delete(':repositoryId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('repositoryId') repositoryId: string,
    ): Promise<void> {
        return this.deleteRepository.execute({ userId, workspaceId, repositoryId });
    }
}
