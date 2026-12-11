import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import {
    AuthenticateWorker,
    CreateWorker,
    CryptoWorkerTokens,
    DeleteWorker,
    DrizzleWorkerRepository,
    GreetWorker,
    GetWorkerStatus,
    ListWorkers,
    ListWorkspaceWorkers,
    RecordHeartbeat,
    ReplaceWorkerToken,
    UpdateWorker,
    WORKER_REPOSITORY,
    WORKER_TOKENS,
    WORKSPACES,
    WorkspaceDirectoryAcl,
    type WorkerRepository,
    type WorkerTokens,
    type Workspaces,
} from '@landed/worker';
import { GetWorkspace, ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, EVENT_BUS, IDS } from '../../common/tokens';
import { WorkspaceModule } from '../workspace/workspace.module';
import { WorkerApiController } from './http/worker-api.controller';
import { WorkerTokenGuard } from './http/worker-token.guard';
import { WorkersController } from './http/workers.controller';

/**
 * Wires the worker context: a workspace's members manage its workers over HTTP, and worker
 * processes connect through the worker API with their token. Membership is read through
 * workspace's public API. Both controllers take JSON bodies only.
 */
@Module({
    imports: [WorkspaceModule],
    controllers: [WorkersController, WorkerApiController],
    providers: [
        {
            provide: WORKER_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleWorkerRepository(db),
        },
        { provide: WORKER_TOKENS, useClass: CryptoWorkerTokens },
        {
            provide: WORKSPACES,
            inject: [ListMembershipsOfUser, GetWorkspace],
            useFactory: (list: ListMembershipsOfUser, get: GetWorkspace) =>
                new WorkspaceDirectoryAcl(list, get),
        },
        {
            provide: ListWorkers,
            inject: [WORKER_REPOSITORY, WORKSPACES, CLOCK],
            useFactory: (workers: WorkerRepository, workspaces: Workspaces, clock: Clock) =>
                new ListWorkers({ workers, workspaces, clock }),
        },
        {
            provide: ListWorkspaceWorkers,
            inject: [WORKER_REPOSITORY, CLOCK],
            useFactory: (workers: WorkerRepository, clock: Clock) =>
                new ListWorkspaceWorkers({ workers, clock }),
        },
        {
            provide: GetWorkerStatus,
            inject: [WORKER_REPOSITORY, CLOCK],
            useFactory: (workers: WorkerRepository, clock: Clock) =>
                new GetWorkerStatus({ workers, clock }),
        },
        {
            provide: CreateWorker,
            inject: [WORKER_REPOSITORY, WORKSPACES, WORKER_TOKENS, IDS, CLOCK],
            useFactory: (
                workers: WorkerRepository,
                workspaces: Workspaces,
                tokens: WorkerTokens,
                ids: IdGenerator,
                clock: Clock,
            ) => new CreateWorker({ workers, workspaces, tokens, ids, clock }),
        },
        {
            provide: ReplaceWorkerToken,
            inject: [WORKER_REPOSITORY, WORKSPACES, WORKER_TOKENS, CLOCK],
            useFactory: (
                workers: WorkerRepository,
                workspaces: Workspaces,
                tokens: WorkerTokens,
                clock: Clock,
            ) => new ReplaceWorkerToken({ workers, workspaces, tokens, clock }),
        },
        {
            provide: DeleteWorker,
            inject: [WORKER_REPOSITORY, WORKSPACES],
            useFactory: (workers: WorkerRepository, workspaces: Workspaces) =>
                new DeleteWorker({ workers, workspaces }),
        },
        {
            provide: AuthenticateWorker,
            inject: [WORKER_REPOSITORY, WORKER_TOKENS],
            useFactory: (workers: WorkerRepository, tokens: WorkerTokens) =>
                new AuthenticateWorker({ workers, tokens }),
        },
        {
            provide: GreetWorker,
            inject: [WORKER_REPOSITORY, WORKSPACES, CLOCK, EVENT_BUS],
            useFactory: (
                workers: WorkerRepository,
                workspaces: Workspaces,
                clock: Clock,
                events: EventBus,
            ) => new GreetWorker({ workers, workspaces, clock, events }),
        },
        {
            provide: UpdateWorker,
            inject: [WORKER_REPOSITORY, WORKSPACES, CLOCK, EVENT_BUS],
            useFactory: (
                workers: WorkerRepository,
                workspaces: Workspaces,
                clock: Clock,
                events: EventBus,
            ) => new UpdateWorker({ workers, workspaces, clock, events }),
        },
        {
            provide: RecordHeartbeat,
            inject: [WORKER_REPOSITORY, CLOCK],
            useFactory: (workers: WorkerRepository, clock: Clock) =>
                new RecordHeartbeat({ workers, clock }),
        },
        WorkerTokenGuard,
    ],
    // The project context checks a project's worker through worker's public API; the run
    // context's job routes authenticate workers with the same guard.
    exports: [
        ListWorkers,
        ListWorkspaceWorkers,
        GetWorkerStatus,
        AuthenticateWorker,
        WorkerTokenGuard,
        // The terminal module's use cases read workers and roles through the same ports.
        WORKER_REPOSITORY,
        WORKSPACES,
    ],
})
export class WorkerModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(WorkersController, WorkerApiController);
    }
}
