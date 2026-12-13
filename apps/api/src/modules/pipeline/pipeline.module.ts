import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { Clock, IdGenerator } from '@landed/kernel';
import { ListAgents, ListBlocks } from '@landed/library';
import {
    CreatePipeline,
    CreateWaitHook,
    CryptoWaitHookSecrets,
    DeletePipeline,
    DrizzlePickRuleRepository,
    DrizzlePipelineRepository,
    DrizzleWaitHookRepository,
    GetWaitHookSecret,
    GetPipeline,
    LibraryCatalogAcl,
    ListPipelineRepositoryUses,
    ListPipelineUses,
    ListPipelines,
    PIPELINE_LIBRARY,
    PIPELINE_PICK_RULES,
    PIPELINE_TICKETS,
    PIPELINE_PROJECTS,
    PIPELINE_REPOSITORY,
    PIPELINE_WAIT_HOOK_SECRETS,
    PIPELINE_WAIT_HOOKS,
    PIPELINE_WORKSPACES,
    ProjectDirectoryAcl,
    RevealWaitHook,
    SavePickRules,
    SavePipeline,
    SetDefaultPipeline,
    UpdatePipeline,
    WorkspaceRolesAcl,
    type Library,
    type PickRuleRepository,
    type PipelineRepository,
    type PipelineTickets,
    type Projects,
    type WaitHookRepository,
    type WaitHookSecrets,
    type Workspaces,
} from '@landed/pipeline';
import { GetProject, ListProjects, ListRepositories } from '@landed/project';
import { TICKET_REPOSITORY, type TicketRepository } from '@landed/run';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { LibraryModule } from '../library/library.module';
import { ProjectModule } from '../project/project.module';
import { WorkspaceModule } from '../workspace/workspace.module';
import { PipelineController } from './http/pipeline.controller';
import { PipelineUsesController } from './http/pipeline-uses.controller';
import { PipelinesController } from './http/pipelines.controller';

/** The read and edit use cases' dependencies, in their injection order. */
const READ_DEPS = [PIPELINE_REPOSITORY, PIPELINE_PICK_RULES, PIPELINE_PROJECTS, CLOCK];
const EDIT_DEPS = [...READ_DEPS, PIPELINE_WORKSPACES];

/**
 * Wires the pipeline context: each project's pipeline over HTTP (JSON bodies only), and which
 * pipeline blocks use the library's agents and blocks. The project is read through project's
 * public API, the role through workspace's, and the agents and blocks through library's.
 */
@Module({
    imports: [WorkspaceModule, ProjectModule, LibraryModule],
    controllers: [PipelineController, PipelinesController, PipelineUsesController],
    providers: [
        {
            provide: PIPELINE_PICK_RULES,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzlePickRuleRepository(db),
        },
        {
            // The run context answers whether a ticket runs on a pipeline; it is read lazily, as
            // the run module imports this one.
            provide: PIPELINE_TICKETS,
            inject: [ModuleRef],
            useFactory: (moduleRef: ModuleRef): PipelineTickets => ({
                isRunning: (workspaceId, projectId, pipelineId) =>
                    moduleRef
                        .get<TicketRepository>(TICKET_REPOSITORY, { strict: false })
                        .isPipelineRunning(workspaceId, projectId, pipelineId),
            }),
        },
        ...[ListPipelines, GetPipeline].map((useCase) => ({
            provide: useCase,
            inject: READ_DEPS,
            useFactory: (
                pipelines: PipelineRepository,
                pickRules: PickRuleRepository,
                projects: Projects,
                clock: Clock,
            ) => new useCase({ pipelines, pickRules, projects, clock }),
        })),
        ...[UpdatePipeline, SetDefaultPipeline, SavePickRules].map((useCase) => ({
            provide: useCase,
            inject: EDIT_DEPS,
            useFactory: (
                pipelines: PipelineRepository,
                pickRules: PickRuleRepository,
                projects: Projects,
                clock: Clock,
                workspaces: Workspaces,
            ) => new useCase({ pipelines, pickRules, projects, clock, workspaces }),
        })),
        {
            provide: CreatePipeline,
            inject: [...EDIT_DEPS, IDS],
            useFactory: (
                pipelines: PipelineRepository,
                pickRules: PickRuleRepository,
                projects: Projects,
                clock: Clock,
                workspaces: Workspaces,
                ids: IdGenerator,
            ) => new CreatePipeline({ pipelines, pickRules, projects, clock, workspaces, ids }),
        },
        {
            provide: DeletePipeline,
            inject: [...EDIT_DEPS, PIPELINE_TICKETS],
            useFactory: (
                pipelines: PipelineRepository,
                pickRules: PickRuleRepository,
                projects: Projects,
                clock: Clock,
                workspaces: Workspaces,
                tickets: PipelineTickets,
            ) => new DeletePipeline({ pipelines, pickRules, projects, clock, workspaces, tickets }),
        },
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
    exports: [
        GetPipeline,
        ListPipelines,
        GetWaitHookSecret,
        ListPipelineRepositoryUses,
        CreatePipeline,
        UpdatePipeline,
        SetDefaultPipeline,
        DeletePipeline,
        SavePipeline,
    ],
})
export class PipelineModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(PipelineController, PipelinesController);
    }
}
