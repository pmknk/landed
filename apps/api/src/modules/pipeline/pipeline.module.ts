import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock } from '@landed/kernel';
import { ListAgents, ListBlocks } from '@landed/library';
import {
    CreateWaitHook,
    CryptoWaitHookSecrets,
    DrizzlePipelineRepository,
    DrizzleWaitHookRepository,
    GetWaitHookSecret,
    GetPipeline,
    LibraryCatalogAcl,
    ListPipelineRepositoryUses,
    ListPipelineUses,
    PIPELINE_LIBRARY,
    PIPELINE_PROJECTS,
    PIPELINE_REPOSITORY,
    PIPELINE_WAIT_HOOK_SECRETS,
    PIPELINE_WAIT_HOOKS,
    PIPELINE_WORKSPACES,
    ProjectDirectoryAcl,
    RevealWaitHook,
    SavePipeline,
    WorkspaceRolesAcl,
    type Library,
    type PipelineRepository,
    type Projects,
    type WaitHookRepository,
    type WaitHookSecrets,
    type Workspaces,
} from '@landed/pipeline';
import { GetProject, ListProjects, ListRepositories } from '@landed/project';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE } from '../../common/tokens';
import { LibraryModule } from '../library/library.module';
import { ProjectModule } from '../project/project.module';
import { WorkspaceModule } from '../workspace/workspace.module';
import { PipelineController } from './http/pipeline.controller';
import { PipelineUsesController } from './http/pipeline-uses.controller';

/**
 * Wires the pipeline context: each project's pipeline over HTTP (JSON bodies only), and which
 * pipeline blocks use the library's agents and blocks. The project is read through project's
 * public API, the role through workspace's, and the agents and blocks through library's.
 */
@Module({
    imports: [WorkspaceModule, ProjectModule, LibraryModule],
    controllers: [PipelineController, PipelineUsesController],
    providers: [
        {
            provide: PIPELINE_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzlePipelineRepository(db),
        },
        {
            provide: PIPELINE_WORKSPACES,
            inject: [ListMembershipsOfUser],
            useFactory: (list: ListMembershipsOfUser) => new WorkspaceRolesAcl(list),
        },
        {
            provide: PIPELINE_PROJECTS,
            inject: [GetProject, ListProjects, ListRepositories],
            useFactory: (get: GetProject, list: ListProjects, repositories: ListRepositories) =>
                new ProjectDirectoryAcl(get, list, repositories),
        },
        {
            provide: PIPELINE_LIBRARY,
            inject: [ListAgents, ListBlocks],
            useFactory: (agents: ListAgents, blocks: ListBlocks) =>
                new LibraryCatalogAcl(agents, blocks),
        },
        {
            provide: GetPipeline,
            inject: [PIPELINE_REPOSITORY, PIPELINE_PROJECTS],
            useFactory: (pipelines: PipelineRepository, projects: Projects) =>
                new GetPipeline({ pipelines, projects }),
        },
        {
            provide: ListPipelineUses,
            inject: [PIPELINE_REPOSITORY, PIPELINE_PROJECTS],
            useFactory: (pipelines: PipelineRepository, projects: Projects) =>
                new ListPipelineUses({ pipelines, projects }),
        },
        {
            provide: ListPipelineRepositoryUses,
            inject: [PIPELINE_REPOSITORY, PIPELINE_PROJECTS],
            useFactory: (pipelines: PipelineRepository, projects: Projects) =>
                new ListPipelineRepositoryUses({ pipelines, projects }),
        },
        {
            provide: SavePipeline,
            inject: [
                PIPELINE_REPOSITORY,
                PIPELINE_PROJECTS,
                PIPELINE_WORKSPACES,
                PIPELINE_LIBRARY,
                CLOCK,
            ],
            useFactory: (
                pipelines: PipelineRepository,
                projects: Projects,
                workspaces: Workspaces,
                library: Library,
                clock: Clock,
            ) => new SavePipeline({ pipelines, projects, workspaces, library, clock }),
        },
        {
            provide: PIPELINE_WAIT_HOOKS,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleWaitHookRepository(db),
        },
        { provide: PIPELINE_WAIT_HOOK_SECRETS, useFactory: () => new CryptoWaitHookSecrets() },
        ...[CreateWaitHook, RevealWaitHook].map((useCase) => ({
            provide: useCase,
            inject: [
                PIPELINE_WAIT_HOOKS,
                PIPELINE_WAIT_HOOK_SECRETS,
                PIPELINE_PROJECTS,
                PIPELINE_WORKSPACES,
                CLOCK,
            ],
            useFactory: (
                hooks: WaitHookRepository,
                secrets: WaitHookSecrets,
                projects: Projects,
                workspaces: Workspaces,
                clock: Clock,
            ) => new useCase({ hooks, secrets, projects, workspaces, clock }),
        })),
        {
            provide: GetWaitHookSecret,
            inject: [PIPELINE_WAIT_HOOKS],
            useFactory: (hooks: WaitHookRepository) => new GetWaitHookSecret({ hooks }),
        },
    ],
    // The run context reads a project's pipeline when a ticket starts, and a Wait block's
    // webhook secret when a call comes in.
    exports: [GetPipeline, GetWaitHookSecret, ListPipelineRepositoryUses],
})
export class PipelineModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(PipelineController);
    }
}
