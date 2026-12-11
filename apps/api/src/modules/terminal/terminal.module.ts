import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, IdGenerator } from '@landed/kernel';
import { ListWorkspaceRepositories } from '@landed/project';
import {
    AuthorizeTerminalStream,
    DrizzleTerminalSessions,
    EndTerminal,
    GetWorkerTerminals,
    OpenTerminal,
    RecordTerminalSessions,
    REPOSITORY_FOLDERS,
    TERMINAL_RELAY,
    TERMINAL_SESSIONS,
    WORKER_REPOSITORY,
    WORKSPACES,
    type RepositoryFolders,
    type TerminalRelay,
    type TerminalSessions,
    type WorkerRepository,
    type Workspaces,
} from '@landed/worker';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { IdentityModule } from '../identity/identity.module';
import { ProjectModule } from '../project/project.module';
import { WorkerModule } from '../worker/worker.module';
import { WsTerminalRelay } from './terminal-relay';
import { TerminalsController } from './terminals.controller';

interface TerminalDeps {
    workers: WorkerRepository;
    workspaces: Workspaces;
    sessions: TerminalSessions;
    relay: TerminalRelay;
    clock: Clock;
}

const DEPS = [WORKER_REPOSITORY, WORKSPACES, TERMINAL_SESSIONS, TERMINAL_RELAY, CLOCK];
const depsOf = (
    workers: WorkerRepository,
    workspaces: Workspaces,
    sessions: TerminalSessions,
    relay: TerminalRelay,
    clock: Clock,
): TerminalDeps => ({ workers, workspaces, sessions, relay, clock });

/**
 * Terminals on workers (the worker context's terminal use cases): the REST routes for their
 * metadata and the WebSocket relay between browsers and workers. It reads repository folders
 * through project's public API; it is its own module because project already imports worker.
 */
@Module({
    imports: [WorkerModule, ProjectModule, IdentityModule],
    controllers: [TerminalsController],
    providers: [
        {
            provide: TERMINAL_SESSIONS,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleTerminalSessions(db),
        },
        WsTerminalRelay,
        { provide: TERMINAL_RELAY, useExisting: WsTerminalRelay },
        {
            provide: REPOSITORY_FOLDERS,
            inject: [ListWorkspaceRepositories],
            useFactory: (list: ListWorkspaceRepositories): RepositoryFolders => ({
                foldersOn: async (workspaceId, workerId) =>
                    (await list.execute({ workspaceId })).flatMap((repository) =>
                        repository.locations
                            .filter((location) => location.workerId === workerId)
                            .map(({ folder }) => folder),
                    ),
            }),
        },
        {
            provide: GetWorkerTerminals,
            inject: DEPS,
            useFactory: (...args: Parameters<typeof depsOf>) =>
                new GetWorkerTerminals(depsOf(...args)),
        },
        {
            provide: EndTerminal,
            inject: DEPS,
            useFactory: (...args: Parameters<typeof depsOf>) => new EndTerminal(depsOf(...args)),
        },
        {
            provide: AuthorizeTerminalStream,
            inject: DEPS,
            useFactory: (...args: Parameters<typeof depsOf>) =>
                new AuthorizeTerminalStream(depsOf(...args)),
        },
        {
            provide: OpenTerminal,
            inject: [...DEPS, REPOSITORY_FOLDERS, IDS],
            useFactory: (
                workers: WorkerRepository,
                workspaces: Workspaces,
                sessions: TerminalSessions,
                relay: TerminalRelay,
                clock: Clock,
                folders: RepositoryFolders,
                ids: IdGenerator,
            ) =>
                new OpenTerminal({
                    ...depsOf(workers, workspaces, sessions, relay, clock),
                    folders,
                    ids,
                }),
        },
        {
            provide: RecordTerminalSessions,
            inject: [TERMINAL_SESSIONS, CLOCK],
            useFactory: (sessions: TerminalSessions, clock: Clock) =>
                new RecordTerminalSessions({ sessions, clock }),
        },
    ],
})
export class TerminalModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(TerminalsController);
    }
}
