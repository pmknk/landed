import {
    Inject,
    Logger,
    Module,
    type MiddlewareConsumer,
    type NestModule,
    type OnModuleInit,
} from '@nestjs/common';
import { GetCurrentSession } from '@landed/identity';
import type { Clock, IdGenerator } from '@landed/kernel';
import type { WakeBell } from '../../common/platform/app-wake-bell';
import {
    AgentMemories,
    ForgetGlobalSkills,
    ListAgents,
    ListMemories,
    ListBlocks,
    ListInstructions,
    ListMcpServers,
    McpServerForTest,
    RecordMcpServerCheck,
    ListSkills,
    PinTicketMemories,
    RecordGlobalScan,
    RecordRepoScan,
    RepoChanges,
    WorkerMcpPresence,
    MachineAgentPresence,
    GetLibraryIndex,
    GetSkillIndex,
} from '@landed/library';
import { GetPipeline, GetWaitHookSecret, ListPipelines } from '@landed/pipeline';
import {
    GetProject,
    ListProjects,
    ListRepositories,
    ListWorkspaceRepositories,
} from '@landed/project';
import {
    ListWorkers,
    ListWorkspaceWorkers,
    WorkerGreeted,
    WorkerSettingsChanged,
} from '@landed/worker';
import {
    ActOnInboxItem,
    ActOnTicket,
    RerunStep,
    CleanUpTicketWorktrees,
    GetTicketWorktree,
    OpenTicketFolder,
    RemoveTicketWorktree,
    DrizzleUsageRepository,
    USAGE_READS,
    UsageQueries,
    type UsageReads,
    CHAT_REPOSITORY,
    ChatReadModel,
    JobMemoryTools,
    MemorySourceAcl,
    RUN_MEMORIES,
    type Memories,
    ChatUseCases,
    ConductorUseCases,
    AgentChatUseCases,
    DrizzleChatRepository,
    type ChatRepository,
    AnswerInboxItem,
    AskQuestion,
    ClaimJob,
    CreateTask,
    CancelTestRun,
    CreateTestRun,
    RefreshSkillIndex,
    RUN_SKILL_INDEX,
    SkillIndexSinkAcl,
    type SkillIndexSink,
    McpServerTestsAcl,
    RUN_MCP_SERVER_TESTS,
    type McpServerTests,
    CreateTicket,
    CreateSubTickets,
    UpdateTicketByAgent,
    DeleteDraft,
    EditDraft,
    StartTicket,
    GetChildRun,
    GetTestRun,
    WriteHelpUseCases,
    StartChildRun,
    StopChildRun,
    DrizzleTestRunRepository,
    type TestRunRepository,
    RUN_WAIT_HOOKS,
    RUN_WORKERS,
    ReceiveWaitHook,
    TEST_RUN_REPOSITORY,
    WaitHooksAcl,
    WakeWaitingTickets,
    type WaitHooks,
    WorkerStatusAcl,
    type Workers,
    DrizzleInboxRepository,
    DrizzleJobRepository,
    DrizzleRunTransaction,
    DrizzleTicketRepository,
    FailJob,
    FinishJob,
    GetInboxItem,
    GetInboxAgentUpdate,
    SetPinAgents,
    UpdateTicketByPerson,
    GetJobState,
    GetTicket,
    HeartbeatJob,
    INBOX_REPOSITORY,
    JOB_REPOSITORY,
    LibrarySourceAcl,
    ListInbox,
    ListTickets,
    ListWorkerTicketRuns,
    PeopleDirectoryAcl,
    PipelineSourceAcl,
    ProjectDirectoryAcl,
    ReportJobProgress,
    RUN_LIBRARY,
    RUN_PEOPLE,
    RUN_PIPELINES,
    RUN_PROJECTS,
    RUN_REPOSITORIES,
    RUN_TRANSACTION,
    RepositoryDirectoryAcl,
    type Repositories,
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
    DrizzleRunLogRepository,
    ReadRunLog,
    ReportRunLog,
    RUN_LOG_REPOSITORY,
    type RunLogRepository,
} from '@landed/run';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import type { InProcessEventBus } from '../../common/platform/in-process-event-bus';
import { CLOCK, DATABASE, EVENT_BUS, IDS, WAKE_BELL } from '../../common/tokens';
import { IdentityModule } from '../identity/identity.module';
import { LibraryModule } from '../library/library.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { ProjectModule } from '../project/project.module';
import { WorkerModule } from '../worker/worker.module';
import { ChildRunsController } from './http/child-runs.controller';
import { InboxController } from './http/inbox.controller';
import { TasksController } from './http/tasks.controller';
import { UsageController } from './http/usage.controller';
import { WorkerTicketRunsController } from './http/worker-ticket-runs.controller';
import { TestRunsController } from './http/test-runs.controller';
import { WriteHelpController } from './http/write-help.controller';
import { ChatController } from './http/chat.controller';
import { AgentChatController } from './http/agent-chat.controller';
import { WorkerChatController } from './http/worker-chat.controller';
import { WorkerMemoryController } from './http/worker-memory.controller';
import { WorkerSubTicketsController } from './http/worker-sub-tickets.controller';
import { WorkerTicketUpdateController } from './http/worker-ticket-update.controller';
import { TicketsController } from './http/tickets.controller';
import { WaitHooksController } from './http/wait-hooks.controller';
import { WorkerJobsController } from './http/worker-jobs.controller';
import { SkillIndexController } from './http/skill-index.controller';
import { WorkerSkillBlobsController } from './http/worker-skill-blobs.controller';
import { WaitScheduler } from './wait-scheduler';
import { LostJobSweeper } from './lost-job-sweeper';
import { TicketWorktreeController } from './http/ticket-worktree.controller';
import { RunLogController } from './http/run-log.controller';
import { WorkerRunLogController } from './http/worker-run-log.controller';
import { RunLogSignals } from './run-log-signals';
import { WorktreeCleanUp } from './worktree-clean-up';
import { DEFAULT_KEEP_TICKET_DAYS } from '@landed/contracts';

/** `LANDED_KEEP_TICKET_DAYS`: days a finished ticket's folder is kept (0: never removed). */
function keepTicketDays(): number {
    const raw = process.env['LANDED_KEEP_TICKET_DAYS']?.trim() ?? '';
    const days = raw === '' ? DEFAULT_KEEP_TICKET_DAYS : Number(raw);
    return Number.isFinite(days) && days >= 0 ? days : DEFAULT_KEEP_TICKET_DAYS;
}

/** The engine's own dependencies, which every use case that moves a ticket takes. */
const ENGINE = [RUN_TRANSACTION, CLOCK, IDS] as const;
type EngineArgs = [RunTransaction, Clock, IdGenerator];
const engineOf = (...[transaction, clock, ids]: EngineArgs) => ({ transaction, clock, ids });

/**
 * Wires the run context: a project's tickets and the workspace's Inbox over HTTP for members,
 * and the worker job protocol for workers (authenticated by worker's `WorkerTokenGuard`). A
 * ticket reads its project through project's public API, its pipeline through pipeline's,
 * its library items through library's, and people's names through identity's. Lost jobs are
 * swept once a minute; waiting tickets are woken every two seconds, and a Wait block's public
 * webhook moves the tickets waiting on it.
 */
@Module({
    imports: [IdentityModule, WorkerModule, LibraryModule, ProjectModule, PipelineModule],
    controllers: [
        TicketsController,
        TicketWorktreeController,
        WaitHooksController,
        TasksController,
        InboxController,
        TestRunsController,
        WriteHelpController,
        ChatController,
        AgentChatController,
        WorkerJobsController,
        WorkerChatController,
        WorkerMemoryController,
        WorkerSubTicketsController,
        WorkerTicketUpdateController,
        ChildRunsController,
        SkillIndexController,
        WorkerSkillBlobsController,
        UsageController,
        WorkerTicketRunsController,
        RunLogController,
        WorkerRunLogController,
    ],
    providers: [
        RunLogSignals,
        {
            provide: RUN_LOG_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleRunLogRepository(db),
        },
        {
            provide: ReportRunLog,
            inject: [JOB_REPOSITORY, RUN_LOG_REPOSITORY, CLOCK],
            useFactory: (jobs: JobRepository, runLogs: RunLogRepository, clock: Clock) =>
                new ReportRunLog({ jobs, runLogs, clock }),
        },
        {
            provide: ReadRunLog,
            inject: [TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE, RUN_LOG_REPOSITORY],
            useFactory: (
                tickets: TicketRepository,
                projects: Projects,
                people: People,
                runLogs: RunLogRepository,
            ) => new ReadRunLog({ tickets, projects, people, runLogs }),
        },
        {
            provide: USAGE_READS,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleUsageRepository(db),
        },
        {
            provide: UsageQueries,
            inject: [USAGE_READS, RUN_PEOPLE, RUN_WORKERS, RUN_PROJECTS, CLOCK],
            useFactory: (
                reads: UsageReads,
                people: People,
                workers: Workers,
                projects: Projects,
                clock: Clock,
            ) => new UsageQueries({ reads, people, workers, projects, clock }),
        },
        {
            provide: RUN_MCP_SERVER_TESTS,
            inject: [McpServerForTest, RecordMcpServerCheck],
            useFactory: (forTest: McpServerForTest, record: RecordMcpServerCheck) =>
                new McpServerTestsAcl(forTest, record),
        },
        {
            provide: RUN_SKILL_INDEX,
            inject: [RecordRepoScan, RecordGlobalScan, RepoChanges],
            useFactory: (repo: RecordRepoScan, global: RecordGlobalScan, changes: RepoChanges) =>
                new SkillIndexSinkAcl(repo, global, changes),
        },
        {
            provide: RefreshSkillIndex,
            inject: [RUN_PEOPLE, RUN_WORKERS, RUN_REPOSITORIES, CreateTestRun, RUN_SKILL_INDEX],
            useFactory: (
                people: People,
                workers: Workers,
                repositories: Repositories,
                createTestRun: CreateTestRun,
                skillIndex: SkillIndexSink,
            ) =>
                new RefreshSkillIndex({
                    people,
                    workers,
                    repositories,
                    createTestRun,
                    skillIndex,
                }),
        },
        {
            provide: RUN_TRANSACTION,
            inject: [DATABASE, RUN_LIBRARY, WAKE_BELL],
            // Jobs are built with the library's agents as they are now; a job queued wakes the
            // workers waiting in their claim (after the commit).
            useFactory: (db: NodePgDatabase, library: Library, bell: WakeBell) =>
                new DrizzleRunTransaction(db, library, (workspaceId) =>
                    bell.ring(`jobs:${workspaceId}`),
                ),
        },
        {
            provide: TICKET_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleTicketRepository(db),
        },
        {
            provide: JOB_REPOSITORY,
            inject: [DATABASE, WAKE_BELL],
            useFactory: (db: NodePgDatabase, bell: WakeBell) =>
                new DrizzleJobRepository(db, (workspaceId) => bell.ring(`jobs:${workspaceId}`)),
        },
        {
            provide: INBOX_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleInboxRepository(db),
        },
        {
            provide: TEST_RUN_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleTestRunRepository(db),
        },
        {
            provide: CHAT_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleChatRepository(db),
        },
        {
            provide: ConductorUseCases,
            inject: [
                RUN_TRANSACTION,
                TICKET_REPOSITORY,
                JOB_REPOSITORY,
                RUN_PEOPLE,
                RUN_PROJECTS,
                RUN_REPOSITORIES,
                RUN_WORKERS,
                RUN_LIBRARY,
                CreateTicket,
                RUN_PIPELINES,
                CLOCK,
                IDS,
            ],
            useFactory: (
                transaction: RunTransaction,
                tickets: TicketRepository,
                jobs: JobRepository,
                people: People,
                projects: Projects,
                repositories: Repositories,
                workers: Workers,
                library: Library,
                createTicket: CreateTicket,
                pipelines: Pipelines,
                clock: Clock,
                ids: IdGenerator,
            ) =>
                new ConductorUseCases({
                    transaction,
                    tickets,
                    jobs,
                    people,
                    projects,
                    repositories,
                    workers,
                    library,
                    createTicket,
                    pipelines,
                    clock,
                    ids,
                }),
        },
        {
            provide: ChatUseCases,
            inject: [
                ...ENGINE,
                CHAT_REPOSITORY,
                RUN_PEOPLE,
                RUN_WORKERS,
                RUN_PROJECTS,
                RUN_REPOSITORIES,
                TICKET_REPOSITORY,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                chats: ChatRepository,
                people: People,
                workers: Workers,
                projects: Projects,
                repositories: Repositories,
                tickets: TicketRepository,
            ) =>
                new ChatUseCases({
                    transaction,
                    clock,
                    ids,
                    chats,
                    people,
                    workers,
                    projects,
                    repositories,
                    tickets,
                }),
        },
        {
            provide: AgentChatUseCases,
            inject: [
                ...ENGINE,
                CHAT_REPOSITORY,
                RUN_PEOPLE,
                RUN_WORKERS,
                RUN_PROJECTS,
                RUN_REPOSITORIES,
                RUN_LIBRARY,
                RUN_MEMORIES,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                chats: ChatRepository,
                people: People,
                workers: Workers,
                projects: Projects,
                repositories: Repositories,
                library: Library,
                memories: Memories,
            ) =>
                new AgentChatUseCases({
                    transaction,
                    clock,
                    ids,
                    chats,
                    people,
                    workers,
                    projects,
                    repositories,
                    library,
                    memories,
                }),
        },
        {
            provide: ChatReadModel,
            inject: [
                JOB_REPOSITORY,
                CHAT_REPOSITORY,
                RUN_LIBRARY,
                RUN_PROJECTS,
                RUN_PIPELINES,
                RUN_REPOSITORIES,
                RUN_WORKERS,
                TICKET_REPOSITORY,
                ListTickets,
                GetTicket,
                ListInbox,
                GetInboxItem,
                RUN_MEMORIES,
                RUN_LOG_REPOSITORY,
            ],
            useFactory: (
                jobs: JobRepository,
                chats: ChatRepository,
                library: Library,
                projects: Projects,
                pipelines: Pipelines,
                repositories: Repositories,
                workers: Workers,
                tickets: TicketRepository,
                listTickets: ListTickets,
                getTicket: GetTicket,
                listInbox: ListInbox,
                getInboxItem: GetInboxItem,
                memories: Memories,
                runLogs: RunLogRepository,
            ) =>
                new ChatReadModel({
                    memories,
                    runLogs,
                    jobs,
                    chats,
                    library,
                    projects,
                    pipelines,
                    repositories,
                    workers,
                    tickets,
                    listTickets,
                    getTicket,
                    listInbox,
                    getInboxItem,
                }),
        },
        {
            provide: RUN_MEMORIES,
            inject: [ListMemories, AgentMemories, PinTicketMemories],
            useFactory: (
                list: ListMemories,
                agentMemories: AgentMemories,
                pinTicketMemories: PinTicketMemories,
            ) => new MemorySourceAcl(list, agentMemories, pinTicketMemories),
        },
        {
            provide: JobMemoryTools,
            inject: [
                JOB_REPOSITORY,
                TICKET_REPOSITORY,
                TEST_RUN_REPOSITORY,
                RUN_PROJECTS,
                RUN_MEMORIES,
                CHAT_REPOSITORY,
            ],
            useFactory: (
                jobs: JobRepository,
                tickets: TicketRepository,
                testRuns: TestRunRepository,
                projects: Projects,
                memories: Memories,
                chats: ChatRepository,
            ) => new JobMemoryTools({ jobs, tickets, testRuns, projects, memories, chats }),
        },
        {
            provide: RUN_WORKERS,
            inject: [ListWorkers, ListWorkspaceWorkers, WorkerMcpPresence, MachineAgentPresence],
            useFactory: (
                list: ListWorkers,
                listOfWorkspace: ListWorkspaceWorkers,
                mcpPresence: WorkerMcpPresence,
                machineAgents: MachineAgentPresence,
            ) => new WorkerStatusAcl(list, listOfWorkspace, mcpPresence, machineAgents),
        },
        {
            provide: RUN_REPOSITORIES,
            inject: [ListWorkspaceRepositories],
            useFactory: (list: ListWorkspaceRepositories) => new RepositoryDirectoryAcl(list),
        },
        {
            provide: RUN_WAIT_HOOKS,
            inject: [GetWaitHookSecret],
            useFactory: (getSecret: GetWaitHookSecret) => new WaitHooksAcl(getSecret),
        },
        {
            provide: RUN_PROJECTS,
            inject: [GetProject, ListRepositories, ListProjects],
            useFactory: (get: GetProject, list: ListRepositories, listProjects: ListProjects) =>
                new ProjectDirectoryAcl(get, list, listProjects),
        },
        {
            provide: RUN_PIPELINES,
            inject: [GetPipeline, ListPipelines],
            useFactory: (get: GetPipeline, list: ListPipelines) => new PipelineSourceAcl(get, list),
        },
        {
            provide: RUN_LIBRARY,
            inject: [
                ListAgents,
                ListSkills,
                ListBlocks,
                ListWorkspaceRepositories,
                ListInstructions,
                ListMcpServers,
                GetLibraryIndex,
                GetSkillIndex,
            ],
            useFactory: (
                agents: ListAgents,
                skills: ListSkills,
                blocks: ListBlocks,
                repositories: ListWorkspaceRepositories,
                instructions: ListInstructions,
                mcpServers: ListMcpServers,
                libraryIndex: GetLibraryIndex,
                skillIndex: GetSkillIndex,
            ) =>
                new LibrarySourceAcl(
                    agents,
                    skills,
                    blocks,
                    repositories,
                    instructions,
                    mcpServers,
                    libraryIndex,
                    skillIndex,
                ),
        },
        {
            provide: RUN_PEOPLE,
            inject: [GetCurrentSession],
            useFactory: (session: GetCurrentSession) => new PeopleDirectoryAcl(session),
        },
        {
            provide: CreateTicket,
            inject: [
                ...ENGINE,
                RUN_PROJECTS,
                RUN_PIPELINES,
                RUN_LIBRARY,
                RUN_PEOPLE,
                RUN_REPOSITORIES,
                RUN_MEMORIES,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                projects: Projects,
                pipelines: Pipelines,
                library: Library,
                people: People,
                repositories: Repositories,
                memories: Memories,
            ) =>
                new CreateTicket({
                    ...engineOf(transaction, clock, ids),
                    projects,
                    pipelines,
                    library,
                    people,
                    repositories,
                    memories,
                }),
        },
        {
            provide: CreateSubTickets,
            inject: [
                ...ENGINE,
                JOB_REPOSITORY,
                RUN_PROJECTS,
                RUN_PIPELINES,
                RUN_LIBRARY,
                RUN_REPOSITORIES,
                RUN_MEMORIES,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
                projects: Projects,
                pipelines: Pipelines,
                library: Library,
                repositories: Repositories,
                memories: Memories,
            ) =>
                new CreateSubTickets({
                    ...engineOf(transaction, clock, ids),
                    jobs,
                    projects,
                    pipelines,
                    library,
                    repositories,
                    memories,
                }),
        },
        {
            provide: UpdateTicketByAgent,
            inject: [...ENGINE, JOB_REPOSITORY, RUN_PROJECTS],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                _ids: IdGenerator,
                jobs: JobRepository,
                projects: Projects,
            ) => new UpdateTicketByAgent({ transaction, clock, jobs, projects }),
        },
        {
            provide: CreateTask,
            inject: [...ENGINE, RUN_PROJECTS, RUN_LIBRARY, RUN_PEOPLE, RUN_REPOSITORIES],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                projects: Projects,
                library: Library,
                people: People,
                repositories: Repositories,
            ) =>
                new CreateTask({
                    ...engineOf(transaction, clock, ids),
                    projects,
                    library,
                    people,
                    repositories,
                }),
        },
        {
            provide: CreateTestRun,
            inject: [
                ...ENGINE,
                RUN_PROJECTS,
                RUN_LIBRARY,
                RUN_PEOPLE,
                RUN_WORKERS,
                RUN_REPOSITORIES,
                RUN_MCP_SERVER_TESTS,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                projects: Projects,
                library: Library,
                people: People,
                workers: Workers,
                repositories: Repositories,
                mcpServerTests: McpServerTests,
            ) =>
                new CreateTestRun({
                    transaction,
                    clock,
                    ids,
                    projects,
                    library,
                    people,
                    workers,
                    repositories,
                    mcpServerTests,
                }),
        },
        {
            provide: GetTestRun,
            inject: [RUN_TRANSACTION, RUN_PEOPLE],
            useFactory: (transaction: RunTransaction, people: People) =>
                new GetTestRun({ transaction, people }),
        },
        {
            provide: CancelTestRun,
            inject: [RUN_TRANSACTION, RUN_PEOPLE, CLOCK],
            useFactory: (transaction: RunTransaction, people: People, clock: Clock) =>
                new CancelTestRun({ transaction, people, clock }),
        },
        {
            provide: WriteHelpUseCases,
            inject: [CreateTestRun, GetTestRun, CancelTestRun],
            useFactory: (
                createTestRun: CreateTestRun,
                getTestRun: GetTestRun,
                cancelTestRun: CancelTestRun,
            ) => new WriteHelpUseCases({ createTestRun, getTestRun, cancelTestRun }),
        },
        ...[StartChildRun, StopChildRun].map((UseCase) => ({
            provide: UseCase,
            inject: [...ENGINE, JOB_REPOSITORY, RUN_LIBRARY],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
                library: Library,
            ) => new UseCase({ ...engineOf(transaction, clock, ids), jobs, library }),
        })),
        {
            provide: GetChildRun,
            inject: [RUN_TRANSACTION],
            useFactory: (transaction: RunTransaction) => new GetChildRun({ transaction }),
        },
        {
            provide: ListWorkerTicketRuns,
            inject: [TICKET_REPOSITORY, JOB_REPOSITORY, RUN_PEOPLE],
            useFactory: (tickets: TicketRepository, jobs: JobRepository, people: People) =>
                new ListWorkerTicketRuns({ tickets, jobs, people }),
        },
        {
            provide: ListTickets,
            inject: [TICKET_REPOSITORY, RUN_PROJECTS],
            useFactory: (tickets: TicketRepository, projects: Projects) =>
                new ListTickets({ tickets, projects }),
        },
        {
            provide: GetTicket,
            inject: [
                TICKET_REPOSITORY,
                JOB_REPOSITORY,
                INBOX_REPOSITORY,
                RUN_PROJECTS,
                RUN_WORKERS,
                RUN_REPOSITORIES,
                CHAT_REPOSITORY,
            ],
            useFactory: (
                tickets: TicketRepository,
                jobs: JobRepository,
                inbox: InboxRepository,
                projects: Projects,
                workers: Workers,
                repositories: Repositories,
                chats: ChatRepository,
            ) => new GetTicket({ tickets, jobs, inbox, projects, workers, repositories, chats }),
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
            provide: RerunStep,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE, RUN_LOG_REPOSITORY],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
                runLogs: RunLogRepository,
            ) =>
                new RerunStep({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    projects,
                    people,
                    runLogs,
                }),
        },
        {
            provide: EditDraft,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE, RUN_REPOSITORIES],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
                repositories: Repositories,
            ) =>
                new EditDraft({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    projects,
                    people,
                    repositories,
                }),
        },
        {
            provide: DeleteDraft,
            inject: [RUN_TRANSACTION, TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
            ) => new DeleteDraft({ transaction, tickets, projects, people }),
        },
        {
            provide: StartTicket,
            inject: [
                ...ENGINE,
                TICKET_REPOSITORY,
                RUN_PROJECTS,
                RUN_PIPELINES,
                RUN_LIBRARY,
                RUN_PEOPLE,
                RUN_REPOSITORIES,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                projects: Projects,
                pipelines: Pipelines,
                library: Library,
                people: People,
                repositories: Repositories,
            ) =>
                new StartTicket({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    projects,
                    pipelines,
                    library,
                    people,
                    repositories,
                }),
        },
        {
            provide: ListInbox,
            inject: [INBOX_REPOSITORY, TICKET_REPOSITORY, RUN_PEOPLE, CLOCK],
            useFactory: (
                inbox: InboxRepository,
                tickets: TicketRepository,
                people: People,
                clock: Clock,
            ) => new ListInbox({ inbox, tickets, people, clock }),
        },
        {
            provide: GetInboxItem,
            inject: [INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (inbox: InboxRepository, people: People) =>
                new GetInboxItem({ inbox, people }),
        },
        {
            provide: GetInboxAgentUpdate,
            inject: [RUN_TRANSACTION, INBOX_REPOSITORY, RUN_PEOPLE],
            useFactory: (transaction: RunTransaction, inbox: InboxRepository, people: People) =>
                new GetInboxAgentUpdate({ transaction, inbox, people }),
        },
        {
            provide: SetPinAgents,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                people: People,
            ) => new SetPinAgents({ ...engineOf(transaction, clock, ids), tickets, people }),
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
        {
            provide: ClaimJob,
            inject: [...ENGINE, JOB_REPOSITORY, TICKET_REPOSITORY, RUN_REPOSITORIES, RUN_WORKERS],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
                tickets: TicketRepository,
                repositories: Repositories,
                workers: Workers,
            ) =>
                new ClaimJob({
                    ...engineOf(transaction, clock, ids),
                    jobs,
                    tickets,
                    repositories,
                    workers,
                }),
        },
        {
            provide: FinishJob,
            inject: [
                ...ENGINE,
                JOB_REPOSITORY,
                RUN_SKILL_INDEX,
                RefreshSkillIndex,
                RUN_MCP_SERVER_TESTS,
                RUN_WORKERS,
            ],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
                skillIndex: SkillIndexSink,
                refresh: RefreshSkillIndex,
                mcpServerTests: McpServerTests,
                workers: Workers,
            ) =>
                new FinishJob({
                    ...engineOf(transaction, clock, ids),
                    jobs,
                    skillIndex,
                    mcpServerTests,
                    // A merged change, or a machine written to: its place is read again.
                    followUps: () => ({
                        rescanRepository: async (workspaceId, repositoryId) => {
                            await refresh.execute({ userId: null, workspaceId, repositoryId });
                        },
                        rescanWorker: async (workspaceId, workerId) => {
                            await refresh.execute({ userId: null, workspaceId, workerId });
                        },
                        machineScanned: async (workspaceId, workerId, scan) => {
                            const worker = (await workers.list(workspaceId)).find(
                                ({ id }) => id === workerId,
                            );
                            if (worker?.showGlobalSkills === true) {
                                await skillIndex.recordGlobalScan(workspaceId, workerId, scan);
                            }
                        },
                    }),
                }),
        },
        {
            provide: FailJob,
            inject: [...ENGINE, JOB_REPOSITORY, RUN_MCP_SERVER_TESTS],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                jobs: JobRepository,
                mcpServerTests: McpServerTests,
            ) => new FailJob({ ...engineOf(transaction, clock, ids), jobs, mcpServerTests }),
        },
        ...[HeartbeatJob, ReportJobProgress, AskQuestion, SweepLostJobs].map((UseCase) => ({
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
        {
            provide: WakeWaitingTickets,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_WORKERS, RUN_REPOSITORIES],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                workers: Workers,
                repositories: Repositories,
            ) =>
                new WakeWaitingTickets({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    workers,
                    repositories,
                }),
        },
        {
            provide: ReceiveWaitHook,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_WAIT_HOOKS],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                hooks: WaitHooks,
            ) => new ReceiveWaitHook({ ...engineOf(transaction, clock, ids), tickets, hooks }),
        },
        ...[GetTicketWorktree, RemoveTicketWorktree, OpenTicketFolder].map((UseCase) => ({
            provide: UseCase,
            inject: [
                RUN_TRANSACTION,
                TICKET_REPOSITORY,
                RUN_PROJECTS,
                RUN_PEOPLE,
                RUN_WORKERS,
                CreateTestRun,
                CLOCK,
            ],
            useFactory: (
                transaction: RunTransaction,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
                workers: Workers,
                createTestRun: CreateTestRun,
                clock: Clock,
            ) =>
                new UseCase({
                    transaction,
                    tickets,
                    projects,
                    people,
                    workers,
                    createTestRun,
                    clock,
                }),
        })),
        {
            provide: CleanUpTicketWorktrees,
            inject: [RUN_TRANSACTION, TICKET_REPOSITORY, RUN_WORKERS, CreateTestRun, CLOCK],
            useFactory: (
                transaction: RunTransaction,
                tickets: TicketRepository,
                workers: Workers,
                createTestRun: CreateTestRun,
                clock: Clock,
            ) =>
                new CleanUpTicketWorktrees({
                    transaction,
                    tickets,
                    workers,
                    createTestRun,
                    clock,
                    keepDays: keepTicketDays(),
                }),
        },
        {
            provide: UpdateTicketByPerson,
            inject: [...ENGINE, TICKET_REPOSITORY, RUN_PROJECTS, RUN_PEOPLE],
            useFactory: (
                transaction: RunTransaction,
                clock: Clock,
                ids: IdGenerator,
                tickets: TicketRepository,
                projects: Projects,
                people: People,
            ) =>
                new UpdateTicketByPerson({
                    ...engineOf(transaction, clock, ids),
                    tickets,
                    projects,
                    people,
                }),
        },
        LostJobSweeper,
        WaitScheduler,
        WorktreeCleanUp,
    ],
    // Ask AI's proposals (the assistant module) apply with these, as the person.
    exports: [
        ConductorUseCases,
        ChatUseCases,
        ChatReadModel,
        CreateTicket,
        StartTicket,
        ActOnTicket,
        RerunStep,
        AnswerInboxItem,
        ActOnInboxItem,
        SetPinAgents,
        DeleteDraft,
        EditDraft,
        GetTicket,
        ListTickets,
        GetInboxItem,
        UpdateTicketByPerson,
        RunLogSignals,
        RUN_MEMORIES,
        RUN_PEOPLE,
        RUN_PROJECTS,
        RUN_WORKERS,
        RUN_LIBRARY,
        RUN_REPOSITORIES,
        RUN_PIPELINES,
        TICKET_REPOSITORY,
        RUN_TRANSACTION,
        // The testing module reads jobs, test runs and chats, and starts test runs.
        JOB_REPOSITORY,
        TEST_RUN_REPOSITORY,
        CHAT_REPOSITORY,
        CreateTestRun,
        GetTestRun,
    ],
})
export class RunModule implements NestModule, OnModuleInit {
    private readonly logger = new Logger(RunModule.name);

    constructor(
        @Inject(EVENT_BUS) private readonly events: InProcessEventBus,
        private readonly refreshSkillIndex: RefreshSkillIndex,
        private readonly forgetGlobalSkills: ForgetGlobalSkills,
    ) {}

    /**
     * The skill index follows the workers: a worker's hello reads its repositories' and (when
     * it opted in) its machine's skills again; turning "Show this machine's personal Claude
     * skills" on reads them, off forgets them. A scan that cannot start is logged, never
     * failing the hello or the save.
     */
    onModuleInit(): void {
        this.events.subscribe(async (event) => {
            try {
                if (event instanceof WorkerGreeted) {
                    await this.refreshSkillIndex.execute({
                        userId: null,
                        workspaceId: event.workspaceId,
                        workerId: event.workerId,
                    });
                }
                if (event instanceof WorkerSettingsChanged) {
                    const { workspaceId, workerId } = event;
                    if (event.showGlobalSkills) {
                        await this.refreshSkillIndex.execute({
                            userId: null,
                            workspaceId,
                            workerId,
                        });
                    } else {
                        await this.forgetGlobalSkills.execute({ workspaceId, workerId });
                    }
                }
            } catch (error) {
                this.logger.warn(
                    `Could not refresh the skill index: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        });
    }

    configure(consumer: MiddlewareConsumer): void {
        consumer
            .apply(JsonBodyOnlyMiddleware)
            .forRoutes(
                TicketsController,
                TicketWorktreeController,
                TasksController,
                InboxController,
                TestRunsController,
                ChatController,
                AgentChatController,
                WorkerJobsController,
                WorkerRunLogController,
                WorkerChatController,
                WorkerMemoryController,
                ChildRunsController,
                SkillIndexController,
            );
    }
}
