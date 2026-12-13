import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ListBlocks } from '@landed/library';
import { ListPipelineRepositoryUses } from '@landed/pipeline';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    CreateProject,
    CreateRepository,
    DeleteProject,
    DeleteRepository,
    DrizzleProjectRepository,
    DrizzleRepositoryStore,
    GetProject,
    GetRepository,
    ListProjects,
    ListRepositories,
    ListWorkspaceRepositories,
    PROJECT_REPOSITORY,
    PROJECT_REPOSITORY_STORE,
    PROJECT_REPOSITORY_USES,
    PROJECT_WORKERS,
    PROJECT_WORKSPACES,
    UpdateProject,
    UpdateRepository,
    WorkerDirectoryAcl,
    WorkspaceRolesAcl,
    type ProjectRepository,
    type RepositoryStore,
    type RepositoryUses,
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
import { RepositoriesController } from './http/repositories.controller';
import { PipelineRepositoryUses } from './pipeline-repository-uses';

/** What the repository use cases take, in their injection order. */
const REPOSITORY_DEPS = [
    PROJECT_REPOSITORY_STORE,
    PROJECT_REPOSITORY,
    PROJECT_REPOSITORY_USES,
    PROJECT_WORKERS,
    PROJECT_WORKSPACES,
] as const;
type RepositoryArgs = [RepositoryStore, ProjectRepository, RepositoryUses, Workers, Workspaces];
const repositoryDepsOf = (
    ...[repositories, projects, repositoryUses, workers, workspaces]: RepositoryArgs
) => ({ repositories, projects, repositoryUses, workers, workspaces });

/**
 * Wires the project context: a workspace's projects and repositories over HTTP (JSON bodies
 * only). Every member reads them; the role that may change them is read through workspace's
 * public API, the workspace's workers through worker's, and the pipeline and flow blocks that
 * use a repository through pipeline's and library's (looked up lazily: the pipeline module
 * imports this one).
 */
@Module({
    imports: [WorkspaceModule, WorkerModule],
    controllers: [ProjectsController, RepositoriesController],
    providers: [
        {
            provide: PROJECT_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleProjectRepository(db),
        },
        {
            provide: PROJECT_REPOSITORY_STORE,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleRepositoryStore(db),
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
            provide: PROJECT_REPOSITORY_USES,
            inject: [ModuleRef],
            useFactory: (moduleRef: ModuleRef) =>
                new PipelineRepositoryUses(
                    () => moduleRef.get(ListPipelineRepositoryUses, { strict: false }),
                    () => moduleRef.get(ListBlocks, { strict: false }),
                ),
        },
        {
            provide: ListProjects,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workspaces: Workspaces) =>
                new ListProjects({ projects, workspaces }),
        },
        {
            provide: GetProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workspaces: Workspaces) =>
                new GetProject({ projects, workspaces }),
        },
        {
            provide: CreateProject,
            inject: [PROJECT_REPOSITORY, PROJECT_REPOSITORY_STORE, PROJECT_WORKSPACES, IDS, CLOCK],
            useFactory: (
                projects: ProjectRepository,
                repositories: RepositoryStore,
                workspaces: Workspaces,
                ids: IdGenerator,
                clock: Clock,
            ) => new CreateProject({ projects, repositories, workspaces, ids, clock }),
        },
        {
            provide: UpdateProject,
            inject: [PROJECT_REPOSITORY, PROJECT_REPOSITORY_STORE, PROJECT_WORKSPACES, CLOCK],
            useFactory: (
                projects: ProjectRepository,
                repositories: RepositoryStore,
                workspaces: Workspaces,
                clock: Clock,
            ) => new UpdateProject({ projects, repositories, workspaces, clock }),
        },
        {
            provide: DeleteProject,
            inject: [PROJECT_REPOSITORY, PROJECT_WORKSPACES],
            useFactory: (projects: ProjectRepository, workspaces: Workspaces) =>
                new DeleteProject({ projects, workspaces }),
        },
        ...[ListRepositories, GetRepository, DeleteRepository].map((UseCase) => ({
            provide: UseCase,
            inject: [...REPOSITORY_DEPS],
            useFactory: (...args: RepositoryArgs) => new UseCase(repositoryDepsOf(...args)),
        })),
        {
            provide: CreateRepository,
            inject: [...REPOSITORY_DEPS, IDS, CLOCK],
            useFactory: (...args: [...RepositoryArgs, IdGenerator, Clock]) => {
                const [repositories, projects, uses, workers, workspaces, ids, clock] = args;
                return new CreateRepository({
                    ...repositoryDepsOf(repositories, projects, uses, workers, workspaces),
                    ids,
                    clock,
                });
            },
        },
        {
            provide: UpdateRepository,
            inject: [...REPOSITORY_DEPS, CLOCK],
            useFactory: (...args: [...RepositoryArgs, Clock]) => {
                const [repositories, projects, uses, workers, workspaces, clock] = args;
                return new UpdateRepository({
                    ...repositoryDepsOf(repositories, projects, uses, workers, workspaces),
                    clock,
                });
            },
        },
        {
            provide: ListWorkspaceRepositories,
            inject: [PROJECT_REPOSITORY_STORE],
            useFactory: (repositories: RepositoryStore) =>
                new ListWorkspaceRepositories({ repositories }),
        },
    ],
    exports: [GetProject, ListProjects, ListRepositories, ListWorkspaceRepositories, UpdateProject],
})
export class ProjectModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(JsonBodyOnlyMiddleware)
            .forRoutes(ProjectsController, RepositoriesController);
    }
}
