import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import {
    CreateAgent,
    CreateBlock,
    CreateInstruction,
    CreateMemory,
    CreateSkill,
    DeleteAgent,
    DeleteBlock,
    DeleteInstruction,
    DeleteMemory,
    DeleteSkill,
    GetAgent,
    GetBlock,
    GetInstruction,
    GetMemory,
    GetSkill,
    SetMemoryStatus,
    UpdateAgent,
    CreateMcpServer,
    DeleteMcpServer,
    UpdateBlock,
    UpdateInstruction,
    UpdateMemory,
    UpdateSkill,
} from '@landed/library';
import {
    CreatePipeline,
    DeletePipeline,
    GetPipeline,
    ListPipelines,
    SavePipeline,
    SetDefaultPipeline,
    UpdatePipeline,
} from '@landed/pipeline';
import { GetProject, ListWorkspaceRepositories, UpdateProject } from '@landed/project';
import {
    ActOnInboxItem,
    ActOnTicket,
    AnswerInboxItem,
    ChatUseCases,
    CreateTestRun,
    GetTestRun,
    CreateTicket,
    DeleteDraft,
    EditDraft,
    GetInboxItem,
    GetTicket,
    RerunStep,
    RUN_LIBRARY,
    RUN_MEMORIES,
    RUN_PEOPLE,
    RUN_PROJECTS,
    RUN_WORKERS,
    SetPinAgents,
    StartTicket,
    TICKET_REPOSITORY,
    UpdateTicketByPerson,
} from '@landed/run';
import { AddPage, UpdatePageContent } from '@landed/worker';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { LibraryModule } from '../library/library.module';
import { PagesModule } from '../pages/pages.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { ProjectModule } from '../project/project.module';
import { RunModule } from '../run/run.module';
import { RunLogSignals } from '../run/run-log-signals';
import { WorkerModule } from '../worker/worker.module';
import { ProposalsController } from './http/proposals.controller';
import { WorkerProposalsController } from './http/worker-proposals.controller';
import type { ProposalDeps } from './proposals/proposal-deps';
import { ProposalsService } from './proposals/proposals.service';

/** Every use case a proposal applies with, in `ProposalDeps` order. */
const INJECT = [
    RUN_LIBRARY,
    RUN_PEOPLE,
    RUN_PROJECTS,
    RUN_MEMORIES,
    TICKET_REPOSITORY,
    GetBlock,
    CreateBlock,
    UpdateBlock,
    DeleteBlock,
    GetInstruction,
    CreateInstruction,
    UpdateInstruction,
    DeleteInstruction,
    GetMemory,
    CreateMemory,
    UpdateMemory,
    SetMemoryStatus,
    DeleteMemory,
    GetAgent,
    CreateAgent,
    UpdateAgent,
    DeleteAgent,
    GetSkill,
    CreateSkill,
    UpdateSkill,
    DeleteSkill,
    AddPage,
    UpdatePageContent,
    GetProject,
    UpdateProject,
    ListWorkspaceRepositories,
    GetPipeline,
    ListPipelines,
    CreatePipeline,
    UpdatePipeline,
    SetDefaultPipeline,
    DeletePipeline,
    SavePipeline,
    CreateTicket,
    StartTicket,
    ActOnTicket,
    RerunStep,
    EditDraft,
    DeleteDraft,
    SetPinAgents,
    GetTicket,
    GetInboxItem,
    AnswerInboxItem,
    ActOnInboxItem,
    UpdateTicketByPerson,
    CreateMcpServer,
    DeleteMcpServer,
    RUN_WORKERS,
    CreateTestRun,
    GetTestRun,
    RunLogSignals,
    ChatUseCases,
] as const;

const KEYS = [
    'library',
    'people',
    'projects',
    'memories',
    'tickets',
    'getBlock',
    'createBlock',
    'updateBlock',
    'deleteBlock',
    'getInstruction',
    'createInstruction',
    'updateInstruction',
    'deleteInstruction',
    'getMemory',
    'createMemory',
    'updateMemory',
    'setMemoryStatus',
    'deleteMemory',
    'getAgent',
    'createAgent',
    'updateAgent',
    'deleteAgent',
    'getSkill',
    'createSkill',
    'updateSkill',
    'deleteSkill',
    'addPage',
    'updatePageContent',
    'getProject',
    'updateProject',
    'listRepositories',
    'getPipeline',
    'listPipelines',
    'createPipeline',
    'updatePipeline',
    'setDefaultPipeline',
    'deletePipeline',
    'savePipeline',
    'createTicket',
    'startTicket',
    'actOnTicket',
    'rerunStep',
    'editDraft',
    'deleteDraft',
    'setPinAgents',
    'getTicket',
    'getInboxItem',
    'answerInboxItem',
    'actOnInboxItem',
    'updateTicketByPerson',
    'createMcpServer',
    'deleteMcpServer',
    'workers',
    'createTestRun',
    'getTestRun',
] as const;

/**
 * Ask AI manages the workspace through proposals the person applies (contracts
 * `run/chat-proposals.ts`): it spans the contexts, so it lives here and applies each proposal
 * with the owning context's use case, as the person.
 */
@Module({
    imports: [WorkerModule, LibraryModule, ProjectModule, PipelineModule, RunModule, PagesModule],
    controllers: [ProposalsController, WorkerProposalsController],
    providers: [
        {
            provide: ProposalsService,
            inject: [...INJECT],
            useFactory: (...args: unknown[]) => {
                const deps: Record<string, unknown> = {};
                KEYS.forEach((key, index) => {
                    deps[key] = args[index];
                });
                const signals = args[KEYS.length] as RunLogSignals;
                const chat = args[KEYS.length + 1] as ChatUseCases;
                deps['notifyTicket'] = (ticketId: string) => signals.notify(ticketId);
                return new ProposalsService(deps as unknown as ProposalDeps, chat);
            },
        },
    ],
})
export class AssistantModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(JsonBodyOnlyMiddleware)
            .forRoutes(ProposalsController, WorkerProposalsController);
    }
}
