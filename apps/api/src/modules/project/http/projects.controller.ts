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
    CreateProject,
    DeleteProject,
    GetProject,
    ListProjects,
    UpdateProject,
} from '@landed/project';
import {
    CreateProjectInput,
    UpdateProjectInput,
    type Project,
    type ProjectList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's projects. Every member may read them; only an Owner or an Admin may create,
 * edit or delete one (a Member is refused with `403`). To anyone outside the workspace every
 * route answers 404 `ProjectNotFound`, so it does not tell whether the workspace exists.
 */
@Controller('workspaces/:workspaceId/projects')
export class ProjectsController {
    constructor(
        private readonly listProjects: ListProjects,
        private readonly getProject: GetProject,
        private readonly createProject: CreateProject,
        private readonly updateProject: UpdateProject,
        private readonly deleteProject: DeleteProject,
    ) {}

    /** The workspace's projects, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<ProjectList> {
        return this.listProjects.execute({ userId, workspaceId });
    }

    @Get(':projectId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ): Promise<Project> {
        return this.getProject.execute({ userId, workspaceId, projectId });
    }

    /**
     * Adds a project, at version 1; `422` `UnknownRepository` for a default repository the
     * workspace does not have, `409` `ProjectKeyTaken` when another project has its key.
     */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateProjectInput)) project: CreateProjectInput,
    ): Promise<Project> {
        return this.createProject.execute({ userId, workspaceId, project });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':projectId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(UpdateProjectInput)) project: UpdateProjectInput,
    ): Promise<Project> {
        return this.updateProject.execute({ userId, workspaceId, projectId, project });
    }

    @Delete(':projectId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ): Promise<void> {
        return this.deleteProject.execute({ userId, workspaceId, projectId });
    }
}
