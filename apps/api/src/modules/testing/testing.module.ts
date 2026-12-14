import {
    Inject,
    Logger,
    Module,
    type MiddlewareConsumer,
    type NestModule,
    type OnModuleDestroy,
    type OnModuleInit,
} from '@nestjs/common';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Clock, IdGenerator } from '@landed/kernel';
import {
    LIBRARY_PEOPLE,
    LIBRARY_WORKSPACES,
    ListTestEnvironments,
    type People,
    type Workspaces,
} from '@landed/library';
import {
    CHAT_REPOSITORY,
    JOB_REPOSITORY,
    RUN_REPOSITORIES,
    RUN_WORKERS,
    TEST_RUN_REPOSITORY,
    TICKET_REPOSITORY,
    type ChatRepository,
    type JobRepository,
    type Repositories,
    type TestRunRepository,
    type TicketRepository,
    type Workers,
} from '@landed/run';
import {
    DrizzleTestStore,
    RecordMachineTests,
    TEST_ENVIRONMENTS,
    TEST_JOBS,
    TEST_STORE,
    TEST_TICKETS,
    TEST_WORKERS,
    TestLibrary,
    TestTools,
    promoteFinishedDrafts,
    type TestEnvironments,
    type TestJobs,
    type TestStore,
    type TestTickets,
    type TestWorkers,
} from '@landed/testing';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { LibraryModule } from '../library/library.module';
import { RunModule } from '../run/run.module';
import { WorkerModule } from '../worker/worker.module';
import { TestsController } from './http/tests.controller';
import { WorkerTestsController } from './http/worker-tests.controller';
import { StartTestsRun } from './start-tests-run';
import {
    LibraryTestEnvironments,
    RunTestJobs,
    RunTestTickets,
    RunTestWorkers,
} from './testing.adapters';

/** How often drafts of finished tickets are made active. */
const PROMOTE_EVERY_MS = 60_000;

/**
 * The testing context (packages/api/testing): Landed's own end-to-end tests, their results and
 * the agents' test tools. It reads jobs, tickets and workers from run and environments (skills)
 * from library through adapters.
 */
@Module({
    imports: [WorkerModule, LibraryModule, RunModule],
    controllers: [TestsController, WorkerTestsController],
    providers: [
        {
            provide: TEST_STORE,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleTestStore(db),
        },
        {
            provide: TEST_TICKETS,
            inject: [TICKET_REPOSITORY],
            useFactory: (tickets: TicketRepository) => new RunTestTickets(tickets),
        },
        {
            provide: TEST_WORKERS,
            inject: [RUN_WORKERS],
            useFactory: (workers: Workers) => new RunTestWorkers(workers),
        },
        {
            provide: TEST_JOBS,
            inject: [JOB_REPOSITORY, TICKET_REPOSITORY, TEST_RUN_REPOSITORY, CHAT_REPOSITORY],
            useFactory: (
                jobs: JobRepository,
                tickets: TicketRepository,
                testRuns: TestRunRepository,
                chats: ChatRepository,
            ) => new RunTestJobs({ jobs, tickets, testRuns, chats }),
        },
        {
            provide: TEST_ENVIRONMENTS,
            inject: [ListTestEnvironments, RUN_REPOSITORIES, RUN_WORKERS],
            useFactory: (
                list: ListTestEnvironments,
                repositories: Repositories,
                workers: Workers,
            ) => new LibraryTestEnvironments({ list, repositories, workers }),
        },
        {
            provide: TestLibrary,
            inject: [
                TEST_STORE,
                LIBRARY_WORKSPACES,
                LIBRARY_PEOPLE,
                TEST_TICKETS,
                TEST_WORKERS,
                TEST_ENVIRONMENTS,
                CLOCK,
                IDS,
            ],
            useFactory: (
                store: TestStore,
                workspaces: Workspaces,
                people: People,
                tickets: TestTickets,
                workers: TestWorkers,
                environments: TestEnvironments,
                clock: Clock,
                ids: IdGenerator,
            ) =>
                new TestLibrary({
                    store,
                    workspaces,
                    people,
                    tickets,
                    workers,
                    environments,
                    clock,
                    ids,
                }),
        },
        {
            provide: TestTools,
            inject: [TEST_STORE, TEST_JOBS, TEST_ENVIRONMENTS, CLOCK, IDS],
            useFactory: (
                store: TestStore,
                jobs: TestJobs,
                environments: TestEnvironments,
                clock: Clock,
                ids: IdGenerator,
            ) => new TestTools({ store, jobs, environments, clock, ids }),
        },
        {
            provide: RecordMachineTests,
            inject: [TEST_STORE, CLOCK, IDS],
            useFactory: (store: TestStore, clock: Clock, ids: IdGenerator) =>
                new RecordMachineTests({ store, clock, ids }),
        },
        StartTestsRun,
    ],
})
export class TestingModule implements NestModule, OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(TestingModule.name);
    private timer: NodeJS.Timeout | null = null;

    constructor(
        @Inject(TEST_STORE) private readonly store: TestStore,
        @Inject(TEST_TICKETS) private readonly tickets: TestTickets,
        @Inject(CLOCK) private readonly clock: Clock,
    ) {}

    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(TestsController, WorkerTestsController);
    }

    /** Drafts of tickets that finished become active from time to time, not only when read. */
    onModuleInit(): void {
        this.timer = setInterval(() => void this.promote(), PROMOTE_EVERY_MS);
        this.timer.unref();
    }

    onModuleDestroy(): void {
        if (this.timer !== null) clearInterval(this.timer);
    }

    private async promote(): Promise<void> {
        try {
            for (const workspaceId of await this.store.workspacesWithDrafts()) {
                await promoteFinishedDrafts(
                    { store: this.store, tickets: this.tickets, clock: this.clock },
                    workspaceId,
                );
            }
        } catch (error) {
            this.logger.warn(`Drafts were not promoted: ${String(error)}`);
        }
    }
}
