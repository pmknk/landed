import type { Provider } from '@nestjs/common';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Clock, IdGenerator } from '@landed/kernel';
import type { WakeBell } from '../../common/platform/app-wake-bell';
import {
    AGENT_REPOSITORY,
    DrizzleWorkerMcpStore,
    ForgetGoneWorkerMcpServers,
    ForgetWorkerMcpServer,
    LIBRARY_PEOPLE,
    LIBRARY_WORKSPACES,
    RecordWorkerMcpReport,
    RefreshWorkerMcpServers,
    RequestWorkerMcpToolList,
    SetWorkerMcpServerEnabled,
    WORKER_MCP_STORE,
    WorkerMcpPresence,
    WorkerMcpRequestsFor,
    WorkerMcpViews,
    type AgentRepository,
    type LibraryRepositoryFolders,
    type LibraryWorkers,
    type People,
    type WorkerMcpStore,
    type Workspaces,
} from '@landed/library';
import { ListWorkspaceRepositories } from '@landed/project';
import { ListWorkspaceWorkers } from '@landed/worker';
import { CLOCK, DATABASE, IDS, WAKE_BELL } from '../../common/tokens';

/** The library's view of the workspace's workers: ids, names and whether each is online. */
export const LIBRARY_WORKERS = Symbol('library.Workers');
/** The library's view of the repositories cloned on a worker. */
export const LIBRARY_REPOSITORY_FOLDERS = Symbol('library.RepositoryFolders');

/** MCP servers from workers: their store, the use cases and the ports on other contexts. */
export const WORKER_MCP_PROVIDERS: Provider[] = [
    {
        provide: WORKER_MCP_STORE,
        inject: [DATABASE, WAKE_BELL],
        // A person's Refresh, Re-check or List tools wakes the workers' held requests at once.
        useFactory: (db: NodePgDatabase, bell: WakeBell) =>
            new DrizzleWorkerMcpStore(db, () => bell.ring('mcp')),
    },
    {
        provide: LIBRARY_WORKERS,
        inject: [ListWorkspaceWorkers],
        useFactory: (list: ListWorkspaceWorkers): LibraryWorkers => ({
            list: async (workspaceId) =>
                (await list.execute({ workspaceId })).workers.map(({ id, name, status }) => ({
                    id,
                    name,
                    online: status === 'online',
                })),
        }),
    },
    {
        provide: LIBRARY_REPOSITORY_FOLDERS,
        inject: [ListWorkspaceRepositories],
        useFactory: (list: ListWorkspaceRepositories): LibraryRepositoryFolders => ({
            on: async (workspaceId, workerId) =>
                (await list.execute({ workspaceId })).flatMap(({ key, locations }) =>
                    locations
                        .filter((one) => one.workerId === workerId)
                        .map(({ folder }) => ({ key, folder })),
                ),
        }),
    },
    {
        provide: WorkerMcpViews,
        inject: [WORKER_MCP_STORE, LIBRARY_WORKERS, LIBRARY_PEOPLE],
        useFactory: (store: WorkerMcpStore, workers: LibraryWorkers, people: People) =>
            new WorkerMcpViews({ store, workers, people }),
    },
    ...[SetWorkerMcpServerEnabled, RequestWorkerMcpToolList].map((UseCase) => ({
        provide: UseCase,
        inject: [WORKER_MCP_STORE, LIBRARY_WORKSPACES, WorkerMcpViews, CLOCK],
        useFactory: (
            store: WorkerMcpStore,
            workspaces: Workspaces,
            views: WorkerMcpViews,
            clock: Clock,
        ) => new UseCase({ store, workspaces, views, clock }),
    })),
    {
        provide: RefreshWorkerMcpServers,
        inject: [WORKER_MCP_STORE, LIBRARY_WORKSPACES, LIBRARY_WORKERS, CLOCK],
        useFactory: (
            store: WorkerMcpStore,
            workspaces: Workspaces,
            workers: LibraryWorkers,
            clock: Clock,
        ) => new RefreshWorkerMcpServers({ store, workspaces, workers, clock }),
    },
    {
        provide: WorkerMcpRequestsFor,
        inject: [WORKER_MCP_STORE, LIBRARY_REPOSITORY_FOLDERS],
        useFactory: (store: WorkerMcpStore, repositories: LibraryRepositoryFolders) =>
            new WorkerMcpRequestsFor({ store, repositories }),
    },
    ...[ForgetWorkerMcpServer, ForgetGoneWorkerMcpServers].map((UseCase) => ({
        provide: UseCase,
        inject: [WORKER_MCP_STORE, LIBRARY_WORKSPACES, LIBRARY_WORKERS, AGENT_REPOSITORY],
        useFactory: (
            store: WorkerMcpStore,
            workspaces: Workspaces,
            workers: LibraryWorkers,
            agents: AgentRepository,
        ) => new UseCase({ store, workspaces, workers, agents }),
    })),
    {
        provide: RecordWorkerMcpReport,
        inject: [WORKER_MCP_STORE, IDS, CLOCK, LIBRARY_WORKERS, AGENT_REPOSITORY],
        useFactory: (
            store: WorkerMcpStore,
            ids: IdGenerator,
            clock: Clock,
            workers: LibraryWorkers,
            agents: AgentRepository,
        ) => new RecordWorkerMcpReport({ store, ids, clock, workers, agents }),
    },
    {
        provide: WorkerMcpPresence,
        inject: [WORKER_MCP_STORE],
        useFactory: (store: WorkerMcpStore) => new WorkerMcpPresence({ store }),
    },
];
