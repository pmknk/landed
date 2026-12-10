import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { GetCurrentSession } from '@landed/identity';
import type { Clock, IdGenerator } from '@landed/kernel';
import { ListAgents, ListBlocks, ListSkills } from '@landed/library';
import { GetPipeline } from '@landed/pipeline';
import { GetProject } from '@landed/project';
import {
    ActOnInboxItem,
    ActOnTicket,
    AnswerInboxItem,
    AskQuestion,
    ClaimJob,
    CreateTicket,
    DrizzleInboxRepository,
    DrizzleJobRepository,
    DrizzleRunTransaction,
    DrizzleTicketRepository,
    FailJob,
    FinishJob,
    GetInboxItem,
    GetJobState,
    GetTicket,
    HeartbeatJob,
    INBOX_REPOSITORY,
    JOB_REPOSITORY,
    LibrarySourceAcl,
    ListInbox,
    ListTickets,
    PeopleDirectoryAcl,
    PipelineSourceAcl,
    ProjectDirectoryAcl,
    ReportJobProgress,
    RUN_LIBRARY,
    RUN_PEOPLE,
    RUN_PIPELINES,
    RUN_PROJECTS,
    RUN_TRANSACTION,
    SweepLostJobs,
    TICKET_REPOSITORY,
    type InboxRepository,
    type JobRepository,
    type Library,
    type People,
    type Pipelines,
    type Projects,
    type RunTransaction,
    type TicketRepository,
} from '@landed/run';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { IdentityModule } from '../identity/identity.module';
import { LibraryModule } from '../library/library.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { ProjectModule } from '../project/project.module';
import { WorkerModule } from '../worker/worker.module';
import { InboxController } from './http/inbox.controller';
import { TicketsController } from './http/tickets.controller';
import { WorkerJobsController } from './http/worker-jobs.controller';
import { LostJobSweeper } from './lost-job-sweeper';

/** The engine's own dependencies, which every use case that moves a ticket takes. */
const ENGINE = [RUN_TRANSACTION, CLOCK, IDS] as const;
type EngineArgs = [RunTransaction, Clock, IdGenerator];
const engineOf = (...[transaction, clock, ids]: EngineArgs) => ({ transaction, clock, ids });

/**
 * Wires the run context: a project's tickets and the workspace's Inbox over HTTP for members,
 * and the worker job protocol for workers (authenticated by worker's `WorkerTokenGuard`). A
 * ticket reads its project through project's public API, its pipeline through pipeline's,
 * its library items through library's, and people's names through identity's. Lost jobs are
 * swept once a minute.
 */
@Module({
    imports: [IdentityModule, WorkerModule, LibraryModule, ProjectModule, PipelineModule],
    controllers: [TicketsController, InboxController, WorkerJobsController],
    providers: [
        {
            provide: RUN_TRANSACTION,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleRunTransaction(db),
        },
        {
            provide: TICKET_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleTicketRepository(db),
        },
        {
            provide: JOB_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleJobRepository(db),
        },
        {
            provide: INBOX_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleInboxRepository(db),
        },
        {
            provide: RUN_PROJECTS,
            inject: [GetProject],
            useFactory: (get: GetProject) => new ProjectDirectoryAcl(get),
        },
        {
            provide: RUN_PIPELINES,
            inject: [GetPipeline],
            useFactory: (get: GetPipeline) => new PipelineSourceAcl(get),
        },
        {
            provide: RUN_LIBRARY,
            inject: [ListAgents, ListSkills, ListBlocks],
            useFactory: (agents: ListAgents, skills: ListSkills, blocks: ListBlocks) =>
                new LibrarySourceAcl(agents, skills, blocks),
        },
        {
            provide: RUN_PEOPLE,
            inject: [GetCurrentSession],
            useFactory: (session: GetCurrentSession) => new PeopleDirectoryAcl(session),
        },
        {
            provide: CreateTicket,
            inject: [...ENGINE, RUN_PROJECTS, RUN_PIPELINES, RUN_LIBRARY, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                projects: Projects,
                pipelines: Pipelines,
                library: Library,
                people: People,
            ) =>
                new CreateTicket({
                    ...engineOf(transaction, clock, ids),
                    projects,
                    pipelines,
                    library,
                    people,
                }),
        },
        {
            provide: ListTickets,
            inject: [TICKET_REPOSITORY, RUN_PROJECTS],
            useFactory: (tickets: TicketRepository, projects: Projects) =>
                new ListTickets({ tickets, projects }),
        },
        {
            provide: GetTicket,
            inject: [TICKET_REPOSITORY, JOB_REPOSITORY, INBOX_REPOSITORY, RUN_PROJECTS],
            useFactory: (
                tickets: TicketRepository,
                jobs: JobRepository,
                inbox: InboxRepository,
                projects: Projects,
            ) => new GetTicket({ tickets, jobs, inbox, projects }),
        },
        {
            provide: ActOnTicket,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
            ) =>
                new ActOnTicket({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    projects,
                    people,
                }),
        },
        {
            provide: ListInbox,
            inject: [INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (inbox: InboxRepository, people: People) =>
                new ListInbox({ inbox, people }),
        },
        {
            provide: GetInboxItem,
            inject: [INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (inbox: InboxRepository, people: People) =>
                new GetInboxItem({ inbox, people }),
        },
        {
            provide: AnswerInboxItem,
            inject: [...ENGINE, INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                inbox: InboxRepository,
                people: People,
            ) => new AnswerInboxItem({ ...engineOf(transaction, clock, ids), inbox, people }),
        },
        {
            provide: ActOnInboxItem,
            inject: [...ENGINE, INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                inbox: InboxRepository,
                people: People,
            ) => new ActOnInboxItem({ ...engineOf(transaction, clock, ids), inbox, people }),
        },
        ...[
            ClaimJob,
            HeartbeatJob,
            ReportJobProgress,
            AskQuestion,
            FinishJob,
            FailJob,
            SweepLostJobs,
        ].map((UseCase) => ({
            provide: UseCase,
            inject: [...ENGINE, JOB_REPOSITORY],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
            ) => new UseCase({ ...engineOf(transaction, clock, ids), jobs }),
        })),
        {
            provide: GetJobState,
            inject: [JOB_REPOSITORY],
            useFactory: (jobs: JobRepository) => new GetJobState({ jobs }),
        },
        LostJobSweeper,
    ],
})
export class RunModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(JsonBodyOnlyMiddleware)
            .forRoutes(TicketsController, InboxController, WorkerJobsController);
    }
}
