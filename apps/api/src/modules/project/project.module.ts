import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    CreateProject,
    DeleteProject,
    DrizzleProjectRepository,
    GetProject,
    ListProjects,
    PROJECT_REPOSITORY,
    PROJECT_WORKERS,
    PROJECT_WORKSPACES,
    UpdateProject,
    WorkerDirectoryAcl,
    WorkspaceRolesAcl,
    type ProjectRepository,
    type Workers,
    type Workspaces,
} from '@landed/project';
import { ListWorkers } from '@landed/worker';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { WorkerModule } from '../worker/worker.module';
import { WorkspaceModule } from '../workspace/workspace.module';
import { ProjectsController } from './http/projects.controller';

/**
 * Wires the project context: a workspace's projects over HTTP (JSON bodies only). Every member
 * reads them; the role that may change them is read through workspace's public API, and the
 * workspace's workers through worker's.
 */
@Module({
    imports: [WorkspaceModule, WorkerModule],
    controllers: [ProjectsController],
    providers: [
        {
            provide: PROJECT_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleProjectRepository(db),
        },
        {
            provide: PROJECT_WORKSPACES,
            inject: [ListMembershipsOfUser],
            useFactory: (list: ListMembershipsOfUser) => new WorkspaceRolesAcl(list),
        },
        {
            provide: PROJECT_WORKERS,
            inject: [ListWorkers],
            useFactory: (list: ListWorkers) => new WorkerDirectoryAcl(list),
        },
        {
            provide: ListProjects,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKERS, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workers: Workers, workspaces: Workspaces) =>
                new ListProjects({ projects, workers, workspaces }),
        },
        {
            provide: GetProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKERS, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workers: Workers, workspaces: Workspaces) =>
                new GetProject({ projects, workers, workspaces }),
        },
        {
            provide: CreateProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKERS, PROJECT_WORKSPACES, IDS, CLOCK],
            useFactory: (
                projects: ProjectRepository,
                workers: Workers,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
            ) => new CreateProject({ projects, workers, workspaces, ids, clock }),
        },
        {
            provide: UpdateProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKERS, PROJECT_WORKSPACES, CLOCK],
            useFactory: (
                projects: ProjectRepository,
                workers: Workers,
                workspaces: Workspaces,
                clock: Clock,
            ) => new UpdateProject({ projects, workers, workspaces, clock }),
        },
        {
            provide: DeleteProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workspaces: Workspaces) =>
                new DeleteProject({ projects, workspaces }),
        },
    ],
    exports: [GetProject, ListProjects],
})
export class ProjectModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(ProjectsController);
    }
}
